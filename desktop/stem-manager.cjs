'use strict';

const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { spawn, execFile } = require('node:child_process');
const { EventEmitter } = require('node:events');

const REQUIRED_PYTHON_PACKAGES = [
  'fastapi',
  'uvicorn',
  'torch',
  'torchaudio',
  'demucs',
  'soundfile',
  'scipy',
];

function findFreeTcpPort(preferred = 8765) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', () => {
      const anySrv = net.createServer();
      anySrv.unref();
      anySrv.listen(0, '127.0.0.1', () => {
        const addr = anySrv.address();
        const port = typeof addr === 'object' && addr ? addr.port : 8765;
        anySrv.close(() => resolve(port));
      });
    });
    srv.listen(preferred, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : preferred;
      srv.close(() => resolve(port));
    });
  });
}

function execAsync(cmd, args, timeoutMs = 8000) {
  return new Promise((resolve) => {
    execFile(
      cmd,
      args,
      { timeout: timeoutMs, windowsHide: true, encoding: 'utf8' },
      (error, stdout, stderr) => {
        resolve({
          ok: !error,
          stdout: (stdout || '').trim(),
          stderr: (stderr || '').trim(),
          error: error ? error.message : null,
        });
      }
    );
  });
}

async function probeHealthEndpoint(port) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const res = await fetch(`http://127.0.0.1:${port}/health`, {
      signal: controller.signal,
      cache: 'no-store',
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    if (data && /SonicForge Demucs/i.test(String(data.service || ''))) {
      return data;
    }
    return null;
  } catch {
    return null;
  }
}

class LocalStemServerManager extends EventEmitter {
  constructor(options) {
    super();
    this.stemDir = options.stemDir;
    this.userDataDir = options.userDataDir;
    this.storageDir = path.join(this.userDataDir, 'stem-jobs');
    this.torchCacheDir = path.join(this.userDataDir, 'torch-cache');
    this.preferredPort = options.preferredPort || 8765;

    this.state = {
      status: 'stopped', // 'stopped' | 'checking' | 'starting' | 'running' | 'external' | 'error'
      managed: false,
      port: this.preferredPort,
      url: `http://127.0.0.1:${this.preferredPort}`,
      pid: null,
      device: null,
      deviceName: null,
      pythonExecutable: null,
      pythonVersion: null,
      missingPackages: [],
      error: null,
    };

    this.child = null;
    this.logs = [];
    this.stopping = false;
    this.healthPollTimer = null;
  }

  getState() {
    return { ...this.state };
  }

  getLogs() {
    return this.logs.slice(-120);
  }

  appendLog(line) {
    const stamp = new Date().toISOString().slice(11, 19);
    const clean = String(line || '').replace(/\r?\n$/, '');
    if (!clean) return;
    this.logs.push(`[${stamp}] ${clean}`);
    if (this.logs.length > 200) {
      this.logs = this.logs.slice(-150);
    }
  }

  updateState(patch) {
    this.state = { ...this.state, ...patch };
    this.emit('status', this.getState());
  }

  getCandidatePythonExecutables() {
    const isWin = process.platform === 'win32';
    const relBin = isWin ? path.join('Scripts', 'python.exe') : path.join('bin', 'python');
    const candidates = [
      path.join(this.stemDir, '.venv', relBin),
      path.join(this.stemDir, 'venv', relBin),
      path.join(this.userDataDir, 'stem-venv', relBin),
    ].filter((p) => fs.existsSync(p));

    if (isWin) {
      candidates.push('python', 'py');
    } else {
      candidates.push('python3', 'python');
    }
    return candidates;
  }

  async resolvePythonAndDeps() {
    if (!fs.existsSync(path.join(this.stemDir, 'server.py'))) {
      return {
        found: false,
        error: `local-stem-server/server.py was not found at "${this.stemDir}".`,
        missingPackages: REQUIRED_PYTHON_PACKAGES,
      };
    }

    const candidates = this.getCandidatePythonExecutables();
    const probeScript = [
      'import json, sys, importlib.util',
      `pkgs = ${JSON.stringify(REQUIRED_PYTHON_PACKAGES)}`,
      'missing = [p for p in pkgs if importlib.util.find_spec(p) is None]',
      'print(json.dumps({"exe": sys.executable, "ver": sys.version.split()[0], "missing": missing}))',
    ].join('; ');

    let bestCandidate = null;
    for (const cmd of candidates) {
      const args = cmd === 'py' ? ['-3', '-c', probeScript] : ['-c', probeScript];
      const res = await execAsync(cmd, args, 10000);
      if (!res.ok || !res.stdout) continue;
      try {
        const parsed = JSON.parse(res.stdout.split(/\r?\n/).pop() || '{}');
        if (parsed.exe) {
          const entry = {
            found: true,
            cmd,
            baseArgs: cmd === 'py' ? ['-3'] : [],
            pythonExecutable: parsed.exe,
            pythonVersion: parsed.ver,
            missingPackages: Array.isArray(parsed.missing) ? parsed.missing : [],
          };
          if (entry.missingPackages.length === 0) {
            return entry;
          }
          if (!bestCandidate) bestCandidate = entry;
        }
      } catch {
        // try next interpreter
      }
    }

    if (bestCandidate) {
      return bestCandidate;
    }

    return {
      found: false,
      error:
        'Python 3.10+ was not found in PATH. Install Python 3.10+ and run local-stem-server dependencies setup.',
      missingPackages: REQUIRED_PYTHON_PACKAGES,
    };
  }

  async checkEnvironment() {
    this.updateState({ status: 'checking', error: null });

    // Check if an existing SonicForge Demucs server is already healthy
    const existingHealth = await probeHealthEndpoint(this.state.port || this.preferredPort);
    if (existingHealth) {
      const runningPort = existingHealth.port || this.state.port || this.preferredPort;
      this.updateState({
        status: this.child ? 'running' : 'external',
        managed: Boolean(this.child),
        port: runningPort,
        url: `http://127.0.0.1:${runningPort}`,
        device: existingHealth.device || 'cpu',
        deviceName: existingHealth.deviceName || 'Local Machine',
        error: null,
      });
      return this.getState();
    }

    const envCheck = await this.resolvePythonAndDeps();
    if (!envCheck.found) {
      this.updateState({
        status: 'stopped',
        pythonExecutable: null,
        pythonVersion: null,
        missingPackages: envCheck.missingPackages,
        error: envCheck.error,
      });
      return this.getState();
    }

    const missing = envCheck.missingPackages;
    this.updateState({
      status: 'stopped',
      pythonExecutable: envCheck.pythonExecutable,
      pythonVersion: envCheck.pythonVersion,
      missingPackages: missing,
      error:
        missing.length > 0
          ? `Missing Python packages: ${missing.join(', ')}. Install via pip install -r local-stem-server/requirements.txt.`
          : null,
    });
    return this.getState();
  }

  async start() {
    if (this.child && (this.state.status === 'running' || this.state.status === 'starting')) {
      return this.getState();
    }

    // Never spawn a second instance if port already serves SonicForge Demucs
    const external = await probeHealthEndpoint(this.preferredPort);
    if (external) {
      this.appendLog(`Adopted existing SonicForge Demucs instance on port ${this.preferredPort}.`);
      this.updateState({
        status: 'external',
        managed: false,
        port: this.preferredPort,
        url: `http://127.0.0.1:${this.preferredPort}`,
        device: external.device || 'cpu',
        deviceName: external.deviceName || 'Host CPU',
        error: null,
      });
      return this.getState();
    }

    this.updateState({ status: 'starting', error: null });
    const envCheck = await this.resolvePythonAndDeps();

    if (!envCheck.found) {
      this.updateState({
        status: 'error',
        missingPackages: envCheck.missingPackages,
        error: envCheck.error,
      });
      return this.getState();
    }

    if (envCheck.missingPackages.length > 0) {
      const msg = `Cannot start Local Demucs Engine — missing Python packages: ${envCheck.missingPackages.join(', ')}.`;
      this.appendLog(msg);
      this.updateState({
        status: 'error',
        pythonExecutable: envCheck.pythonExecutable,
        pythonVersion: envCheck.pythonVersion,
        missingPackages: envCheck.missingPackages,
        error: msg,
      });
      return this.getState();
    }

    fs.mkdirSync(this.storageDir, { recursive: true });
    fs.mkdirSync(this.torchCacheDir, { recursive: true });

    const port = await findFreeTcpPort(this.preferredPort);
    this.stopping = false;

    const args = [
      ...envCheck.baseArgs,
      '-m',
      'uvicorn',
      'server:app',
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
    ];

    this.appendLog(`Launching Demucs backend (${envCheck.pythonExecutable}) on port ${port}...`);

    const child = spawn(envCheck.cmd, args, {
      cwd: this.stemDir,
      windowsHide: true,
      env: {
        ...process.env,
        PORT: String(port),
        LOCAL_STEM_PORT: String(port),
        SONICFORGE_STEM_STORAGE_DIR: this.storageDir,
        TORCH_HOME: this.torchCacheDir,
        PYTHONIOENCODING: 'utf-8',
        PYTHONUTF8: '1',
      },
    });

    this.child = child;
    this.updateState({
      status: 'starting',
      managed: true,
      port,
      url: `http://127.0.0.1:${port}`,
      pid: child.pid || null,
      pythonExecutable: envCheck.pythonExecutable,
      pythonVersion: envCheck.pythonVersion,
      missingPackages: [],
    });

    child.stdout.on('data', (chunk) => this.appendLog(chunk.toString('utf8')));
    child.stderr.on('data', (chunk) => this.appendLog(chunk.toString('utf8')));

    child.on('exit', (code, signal) => {
      this.child = null;
      this.stopHealthWatch();
      if (this.stopping) {
        this.appendLog('Local Demucs backend stopped safely.');
        this.updateState({
          status: 'stopped',
          managed: false,
          pid: null,
          error: null,
        });
      } else {
        const msg = `Local Demucs process exited unexpectedly (code ${code ?? signal ?? 'unknown'}).`;
        this.appendLog(msg);
        this.updateState({
          status: 'error',
          managed: false,
          pid: null,
          error: msg,
        });
      }
    });

    // Poll /health until ready (up to 25 seconds for PyTorch import)
    for (let i = 0; i < 50; i++) {
      if (!this.child || this.stopping) break;
      const health = await probeHealthEndpoint(port);
      if (health) {
        this.updateState({
          status: 'running',
          managed: true,
          port,
          url: `http://127.0.0.1:${port}`,
          device: health.device || 'cpu',
          deviceName: health.deviceName || 'Host CPU',
          error: null,
        });
        this.startHealthWatch(port);
        return this.getState();
      }
      await new Promise((r) => setTimeout(r, 500));
    }

    if (this.state.status === 'starting') {
      this.updateState({
        status: 'error',
        error: 'Local Demucs server timed out waiting for /health readiness. Check Engine Logs.',
      });
    }
    return this.getState();
  }

  startHealthWatch(port) {
    this.stopHealthWatch();
    this.healthPollTimer = setInterval(async () => {
      if (!this.child || this.stopping) return;
      const h = await probeHealthEndpoint(port);
      if (!h && this.state.status === 'running') {
        this.appendLog('Warning: Local Demucs /health probe did not respond.');
      }
    }, 10000);
  }

  stopHealthWatch() {
    if (this.healthPollTimer) {
      clearInterval(this.healthPollTimer);
      this.healthPollTimer = null;
    }
  }

  async stop() {
    this.stopHealthWatch();
    if (!this.child) {
      this.updateState({ status: 'stopped', managed: false, pid: null });
      return this.getState();
    }

    this.stopping = true;
    const pid = this.child.pid;
    this.appendLog(`Stopping managed Local Demucs process (PID ${pid})...`);

    if (process.platform === 'win32' && pid) {
      await execAsync('taskkill', ['/pid', String(pid), '/t', '/f'], 5000);
    } else {
      try {
        this.child.kill('SIGTERM');
      } catch {
        // ignore
      }
      await new Promise((r) => setTimeout(r, 1200));
      if (this.child) {
        try {
          this.child.kill('SIGKILL');
        } catch {
          // ignore
        }
      }
    }

    this.child = null;
    this.stopping = false;
    this.updateState({ status: 'stopped', managed: false, pid: null, error: null });
    return this.getState();
  }
}

module.exports = {
  LocalStemServerManager,
  REQUIRED_PYTHON_PACKAGES,
  probeHealthEndpoint,
};
