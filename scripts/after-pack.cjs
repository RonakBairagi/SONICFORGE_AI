'use strict';

const fs = require('node:fs');
const path = require('node:path');

function copyDirClean(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.name.startsWith('.env')) continue;
    const sPath = path.join(src, entry.name);
    const dPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirClean(sPath, dPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(sPath, dPath);
    }
  }
}

/**
 * Electron-builder's extraResources filter strips `node_modules` folders automatically.
 * This cross-platform hook copies the traced Next.js standalone `node_modules` folder into
 * the packaged app's `resources/standalone/node_modules` directory on Windows, macOS, and Linux.
 */
exports.default = async function afterPack(context) {
  const projectDir = context.packager?.projectDir || process.cwd();
  const srcModules = path.join(projectDir, 'desktop-dist', 'standalone', 'node_modules');
  if (!fs.existsSync(srcModules)) {
    throw new Error(`Missing standalone node_modules at "${srcModules}". Run desktop:prepare first.`);
  }

  let resourcesDir;
  if (context.electronPlatformName === 'darwin') {
    const productName = context.packager?.appInfo?.productFilename || 'SonicForge AI';
    resourcesDir = path.join(context.appOutDir, `${productName}.app`, 'Contents', 'Resources');
  } else {
    resourcesDir = path.join(context.appOutDir, 'resources');
  }

  const destModules = path.join(resourcesDir, 'standalone', 'node_modules');
  if (!fs.existsSync(destModules)) {
    console.log(`[afterPack] Copying Next.js standalone node_modules to ${destModules}...`);
    copyDirClean(srcModules, destModules);
  }
};
