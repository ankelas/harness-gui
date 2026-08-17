'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {
  commandLauncher,
  resolveDshLauncher
} = require('../dsh-launcher');

test('uses a configured JavaScript entrypoint through Node', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-gui-launcher-'));
  try {
    const entrypoint = path.join(root, 'bin.js');
    fs.writeFileSync(entrypoint, '');
    const result = resolveDshLauncher({
      env: { DSH_BIN: entrypoint, DSH_NODE: 'custom-node' },
      home: root,
      platform: 'win32',
      run: () => { throw new Error('not expected'); }
    });
    assert.equal(result.command, 'custom-node');
    assert.deepEqual(result.args, [entrypoint, 'web']);
    assert.equal(result.shell, false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('prefers the stable DSH Profile entrypoint', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-gui-profile-'));
  try {
    const entrypoint = path.join(
      home,
      '.dsh',
      'profiles',
      'node_modules',
      '@deepseek-ai',
      'dsh',
      'lib',
      'bin.js'
    );
    fs.mkdirSync(path.dirname(entrypoint), { recursive: true });
    fs.writeFileSync(entrypoint, '');
    const result = resolveDshLauncher({
      env: {},
      home,
      platform: 'win32',
      run: () => { throw new Error('not expected'); }
    });
    assert.equal(result.entrypoint, entrypoint);
    assert.equal(result.source, 'DSH profile');
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('runs Windows command shims through a shell instead of Node', () => {
  const result = commandLauncher('C:\\tools\\dsh.cmd', 'win32', 'PATH');
  assert.equal(result.command, 'C:\\tools\\dsh.cmd');
  assert.deepEqual(result.args, ['web']);
  assert.equal(result.shell, true);
});

test('reports a missing configured entrypoint immediately', () => {
  const result = resolveDshLauncher({
    env: { DSH_BIN: 'Z:\\missing\\bin.js' },
    home: 'Z:\\missing',
    platform: 'win32',
    run: () => { throw new Error('not expected'); }
  });
  assert.match(result.error, /DSH_BIN/);
});
