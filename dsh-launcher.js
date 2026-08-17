'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');

function readCommand(command, run = execSync) {
  try {
    return String(run(command, {
      encoding: 'utf8',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore']
    })).trim();
  } catch {
    return '';
  }
}

function existingFile(filename, fsImpl = fs) {
  if (!filename) return null;
  try {
    const resolved = path.resolve(filename);
    return fsImpl.statSync(resolved).isFile() ? resolved : null;
  } catch {
    return null;
  }
}

function npxRoot(cacheRoot) {
  if (!cacheRoot || !String(cacheRoot).trim()) return null;
  const resolved = path.resolve(String(cacheRoot).trim());
  return path.basename(resolved).toLowerCase() === '_npx'
    ? resolved
    : path.join(resolved, '_npx');
}

function newestNpxEntrypoint(roots, fsImpl = fs) {
  const matches = [];
  const seen = new Set();

  for (const root of roots) {
    if (!root) continue;
    const key = process.platform === 'win32' ? root.toLowerCase() : root;
    if (seen.has(key)) continue;
    seen.add(key);

    try {
      for (const entry of fsImpl.readdirSync(root, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const candidate = path.join(
          root,
          entry.name,
          'node_modules',
          '@deepseek-ai',
          'dsh',
          'lib',
          'bin.js'
        );
        const found = existingFile(candidate, fsImpl);
        if (!found) continue;
        matches.push({ filename: found, mtimeMs: fsImpl.statSync(found).mtimeMs });
      }
    } catch {}
  }

  matches.sort((left, right) => right.mtimeMs - left.mtimeMs);
  return matches[0]?.filename || null;
}

function nodeScriptLauncher(entrypoint, nodeBin, source) {
  return {
    command: nodeBin,
    args: [entrypoint, 'web'],
    shell: false,
    source,
    entrypoint
  };
}

function commandLauncher(command, platform, source) {
  const needsShell = platform === 'win32' && /\.(?:cmd|bat)$/i.test(command);
  return {
    command,
    args: ['web'],
    shell: needsShell,
    source,
    entrypoint: command
  };
}

function resolveDshLauncher(options = {}) {
  const env = options.env || process.env;
  const platform = options.platform || process.platform;
  const home = options.home || os.homedir();
  const fsImpl = options.fsImpl || fs;
  const run = options.run || execSync;
  const nodeBin = env.DSH_NODE || options.nodeBin || 'node';

  if (env.DSH_BIN && String(env.DSH_BIN).trim()) {
    const configured = existingFile(String(env.DSH_BIN).trim(), fsImpl);
    if (!configured) {
      return { error: `DSH_BIN 指向不存在的文件：${env.DSH_BIN}` };
    }
    if (/\.(?:c|m)?js$/i.test(configured)) {
      return nodeScriptLauncher(configured, nodeBin, 'DSH_BIN');
    }
    return commandLauncher(configured, platform, 'DSH_BIN');
  }

  // A Profile install is stable across npm/npx cache cleanup, so prefer it.
  const profileEntrypoint = existingFile(path.join(
    home,
    '.dsh',
    'profiles',
    'node_modules',
    '@deepseek-ai',
    'dsh',
    'lib',
    'bin.js'
  ), fsImpl);
  if (profileEntrypoint) {
    return nodeScriptLauncher(profileEntrypoint, nodeBin, 'DSH profile');
  }

  const globalRoot = readCommand('npm root -g', run);
  const globalEntrypoint = existingFile(path.join(
    globalRoot,
    '@deepseek-ai',
    'dsh',
    'lib',
    'bin.js'
  ), fsImpl);
  if (globalEntrypoint) {
    return nodeScriptLauncher(globalEntrypoint, nodeBin, 'npm global');
  }

  const cacheRoots = [
    npxRoot(env.npm_config_cache),
    npxRoot(readCommand('npm config get cache', run)),
    platform === 'win32'
      ? path.join(home, 'AppData', 'Local', 'npm-cache', '_npx')
      : path.join(home, '.npm', '_npx'),
    // Existing installations created by the local Node/npm layout.
    platform === 'win32' ? 'C:\\Prgram Files\\node_cache\\_npx' : null
  ];
  const npxEntrypoint = newestNpxEntrypoint(cacheRoots, fsImpl);
  if (npxEntrypoint) {
    return nodeScriptLauncher(npxEntrypoint, nodeBin, 'npx cache');
  }

  const pathResult = platform === 'win32'
    ? readCommand('where.exe dsh', run)
    : readCommand('command -v dsh', run);
  const pathCommand = pathResult.split(/\r?\n/).map(value => value.trim()).find(Boolean);
  if (pathCommand) return commandLauncher(pathCommand, platform, 'PATH');

  return {
    error: '未找到 DeepSeek Harness CLI。请重新安装 DSH，或设置 DSH_BIN 为 @deepseek-ai/dsh/lib/bin.js 的完整路径。'
  };
}

module.exports = {
  commandLauncher,
  newestNpxEntrypoint,
  nodeScriptLauncher,
  resolveDshLauncher
};
