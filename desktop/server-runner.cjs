'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const { fork } = require('node:child_process');

/**
 * Endpoints requiring private provider credentials (ElevenLabs, RimeTTS, Gemini, YouTube, Google Maps).
 * When running from a distributed desktop binary (without local secret keys bundled inside),
 * requests are relayed securely to the user's configured SonicForge Cloud Backend URL (Vercel).
 */
const CLOUD_RELAY_PREFIXES = [
  '/api/music/',
  '/api/sound-effects/',
  '/api/lyrics/',
  '/api/assistant/',
  '/api/voice/',
  '/api/learning/',
  '/api/health/ask',
  '/api/places/assist',
  '/api/maps/',
  '/api/stems/split',
  '/api/stems/create',
  '/api/stems/status',
  '/api/stems/download',
  '/api/stems/link',
  '/api/video-creator/',
];

function shouldRelayToCloud(urlPath) {
  return CLOUD_RELAY_PREFIXES.some((prefix) => urlPath.startsWith(prefix));
}

function getAvailablePort(preferred = 0) {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', () => {
      if (preferred !== 0) {
        getAvailablePort(0).then(resolve, reject);
      } else {
        reject(new Error('No free local port available.'));
      }
    });
    srv.listen(preferred, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 3456;
      srv.close(() => resolve(port));
    });
  });
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function proxyHttpRequest(targetBaseUrl, req, res, bodyBuf) {
  const target = new URL(req.url || '/', targetBaseUrl);
  const lib = target.protocol === 'https:' ? https : http;

  const headers = { ...req.headers };
  delete headers.host;
  delete headers.connection;
  if (bodyBuf && bodyBuf.length > 0) {
    headers['content-length'] = String(bodyBuf.length);
  }

  const upstreamReq = lib.request(
    target,
    {
      method: req.method,
      headers,
      timeout: 55000,
    },
    (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers);
      upstreamRes.pipe(res);
    }
  );

  upstreamReq.on('timeout', () => {
    upstreamReq.destroy(new Error('Upstream timeout'));
  });

  upstreamReq.on('error', (err) => {
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          error: `Desktop cloud relay could not reach "${targetBaseUrl}": ${err.message}`,
          code: 'CLOUD_RELAY_UNREACHABLE',
        })
      );
    }
  });

  if (bodyBuf && bodyBuf.length > 0) {
    upstreamReq.write(bodyBuf);
  }
  upstreamReq.end();
}

async function waitForHttpReady(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (res.status > 0) return true;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

class DesktopWebRuntime {
  constructor(options) {
    this.standaloneDir = options.standaloneDir;
    this.getCloudBackendUrl = options.getCloudBackendUrl;
    this.getStemPort = options.getStemPort;
    this.hasLocalSecrets = options.hasLocalSecrets || false;

    this.nextChild = null;
    this.proxyServer = null;
    this.publicPort = null;
    this.internalNextPort = null;
  }

  async start() {
    const serverEntry = path.join(this.standaloneDir, 'server.js');
    if (!fs.existsSync(serverEntry)) {
      throw new Error(`Packaged Next.js standalone server not found at "${serverEntry}".`);
    }

    this.internalNextPort = await getAvailablePort(0);
    this.publicPort = await getAvailablePort(3488);

    const stemPort = this.getStemPort ? String(this.getStemPort()) : '8765';

    // Run Next.js standalone server inside Electron's built-in Node runtime (ELECTRON_RUN_AS_NODE=1)
    this.nextChild = fork(serverEntry, [], {
      cwd: this.standaloneDir,
      silent: true,
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        NODE_ENV: 'production',
        HOSTNAME: '127.0.0.1',
        PORT: String(this.internalNextPort),
        SONICFORGE_DESKTOP: '1',
        LOCAL_STEM_PORT: stemPort,
        NEXT_PUBLIC_APP_URL: `http://localhost:${this.publicPort}`,
      },
    });

    this.nextChild.stdout?.on('data', (d) => {
      console.log('[Desktop Next]', d.toString('utf8').trim());
    });
    this.nextChild.stderr?.on('data', (d) => {
      console.error('[Desktop Next Err]', d.toString('utf8').trim());
    });

    const ready = await waitForHttpReady(`http://127.0.0.1:${this.internalNextPort}/login`, 25000);
    if (!ready) {
      throw new Error('Local SonicForge Next.js runtime failed to become ready in time.');
    }

    // Bind front proxy on localhost:<publicPort> so Firebase localhost auth + getUserMedia work cleanly
    const internalBase = `http://127.0.0.1:${this.internalNextPort}`;
    this.proxyServer = http.createServer(async (req, res) => {
      try {
        const body = req.method === 'GET' || req.method === 'HEAD' ? null : await readRequestBody(req);
        const urlPath = (req.url || '/').split('?')[0];
        const cloudUrl = this.getCloudBackendUrl ? this.getCloudBackendUrl() : null;

        if (!this.hasLocalSecrets && cloudUrl && shouldRelayToCloud(urlPath)) {
          proxyHttpRequest(cloudUrl, req, res, body);
          return;
        }

        proxyHttpRequest(internalBase, req, res, body);
      } catch (err) {
        if (!res.headersSent) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: err.message }));
        }
      }
    });

    await new Promise((resolve, reject) => {
      this.proxyServer.once('error', reject);
      this.proxyServer.listen(this.publicPort, 'localhost', resolve);
    });

    return `http://localhost:${this.publicPort}`;
  }

  async stop() {
    if (this.proxyServer) {
      await new Promise((resolve) => this.proxyServer.close(() => resolve()));
      this.proxyServer = null;
    }
    if (this.nextChild) {
      try {
        this.nextChild.kill('SIGTERM');
      } catch {
        // ignore
      }
      this.nextChild = null;
    }
  }
}

module.exports = {
  DesktopWebRuntime,
  shouldRelayToCloud,
};
