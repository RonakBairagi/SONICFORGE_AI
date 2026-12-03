import fs from 'node:fs';
import path from 'node:path';
import Module from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const moduleCache = new Map();

function loadTsFile(absPath) {
  const normalized = path.normalize(absPath);
  if (moduleCache.has(normalized)) {
    return moduleCache.get(normalized).exports;
  }

  const source = fs.readFileSync(normalized, 'utf8');
  const transpiled = ts.transpileModule(source, {
    fileName: normalized,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
      moduleResolution: ts.ModuleResolutionKind.NodeJs,
      strict: false,
    },
  });

  const mod = new Module(normalized);
  mod.filename = normalized;
  mod.paths = Module._nodeModulePaths(path.dirname(normalized));
  moduleCache.set(normalized, mod);

  const dir = path.dirname(normalized);
  const baseRequire = Module.createRequire(normalized);

  const customRequire = (specifier) => {
    if (specifier.startsWith('./') || specifier.startsWith('../')) {
      const candidateTs = path.resolve(dir, `${specifier}.ts`);
      if (fs.existsSync(candidateTs)) {
        return loadTsFile(candidateTs);
      }
      const candidateIndexTs = path.resolve(dir, specifier, 'index.ts');
      if (fs.existsSync(candidateIndexTs)) {
        return loadTsFile(candidateIndexTs);
      }
    }
    if (specifier.startsWith('@/')) {
      const candidateTs = path.resolve(ROOT_DIR, 'src', `${specifier.slice(2)}.ts`);
      if (fs.existsSync(candidateTs)) {
        return loadTsFile(candidateTs);
      }
    }
    return baseRequire(specifier);
  };

  mod.require = customRequire;
  const wrapped = `(function(exports, require, module, __filename, __dirname) {\n${transpiled.outputText}\n})`;
  const vm = baseRequire('node:vm');
  const compiledFn = vm.runInThisContext(wrapped, { filename: normalized });
  compiledFn.call(mod.exports, mod.exports, customRequire, mod, normalized, dir);

  return mod.exports;
}

export function importProjectTs(relativeFromRoot) {
  const absPath = path.resolve(ROOT_DIR, relativeFromRoot);
  return loadTsFile(absPath);
}
