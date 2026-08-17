'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn, exec } = require('child_process');
const { app, BrowserWindow, WebContentsView, ipcMain } = require('electron');
const { loadAllStats, DSH_DIR } = require('./reader');
const { resolveDshLauncher } = require('./dsh-launcher');

const LOG = process.env.DSH_APP_LOG || path.join(require('os').tmpdir(), 'dsh-stats-app.log');

// 将 Chromium 缓存/网络数据放到项目目录，避免 C 盘用户目录权限问题
app.setPath('userData', path.join(__dirname, '.userdata'));
function log(m) {
  try { fs.appendFileSync(LOG, new Date().toISOString() + ' ' + m + '\n'); } catch {}
}

const WEB_URL = process.env.DSH_WEB_URL || 'http://127.0.0.1:3080';
const NODE_BIN = process.env.DSH_NODE || 'node';
const DSH_LAUNCHER = resolveDshLauncher({ nodeBin: NODE_BIN });
const TOOLBAR_H = 56;

if (DSH_LAUNCHER.error) {
  log('dsh launcher unavailable: ' + DSH_LAUNCHER.error);
} else {
  log(`dsh launcher: source=${DSH_LAUNCHER.source} command=${DSH_LAUNCHER.command} entry=${DSH_LAUNCHER.entrypoint}`);
}

let win = null;
let statsView = null;
let webView = null;
let dshProc = null;
let currentView = 'stats';
let startingDsh = false;
let webLoadFailed = false;

process.on('uncaughtException', (e) => log('uncaught: ' + (e && e.message) + '\n' + ((e && e.stack) || '').slice(0, 600)));
app.on('render-process-gone', (e, w, d) => log('render gone: ' + JSON.stringify(d)));
app.on('child-process-gone', (e, d) => log('child gone: ' + JSON.stringify(d)));

/* ---------- Harness 进程管理 ---------- */

function checkPort(timeoutMs = 1200) {
  return new Promise((resolve) => {
    const req = http.get(WEB_URL + '/', { timeout: timeoutMs }, (res) => {
      res.resume();
      resolve(true);
    });
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.on('error', () => resolve(false));
  });
}

function getPortPid(port) {
  return new Promise((resolve) => {
    exec('netstat -ano', { windowsHide: true }, (err, stdout) => {
      if (err) return resolve(null);
      const lines = String(stdout).split('\n');
      for (const line of lines) {
        const m = line.match(new RegExp('TCP\\s+127\\\.0\\\.0\\\.1:' + port + '\\s+.*LISTENING\\s+(\\d+)'));
        if (m) return resolve(parseInt(m[1]));
      }
      resolve(null);
    });
  });
}

async function dshStatus() {
  const running = await checkPort();
  return { running, url: WEB_URL, managed: !!dshProc };
}

async function startDsh() {
  if (startingDsh) return { ok: false, error: '已在启动中，请稍候' };
  if (await checkPort(1000)) return { ok: true, already: true };
  if (DSH_LAUNCHER.error) return { ok: false, error: DSH_LAUNCHER.error };
  startingDsh = true;
  try {
    let processFailure = null;
    let stderrTail = '';
    const child = spawn(DSH_LAUNCHER.command, DSH_LAUNCHER.args, {
      cwd: process.env.DSH_CWD || require('os').homedir(),
      env: process.env,
      detached: true,
      windowsHide: true,
      shell: DSH_LAUNCHER.shell,
      stdio: ['ignore', 'ignore', 'pipe']
    });
    dshProc = child;
    child.stderr.on('data', (d) => {
      const text = String(d);
      stderrTail = (stderrTail + text).slice(-1600);
      log('dsh stderr: ' + text.slice(0, 1200));
    });
    child.on('error', (e) => {
      processFailure = '无法启动 DSH：' + e.message;
      log('dsh spawn error: ' + e.message);
    });
    child.on('exit', (code) => {
      if (dshProc === child) dshProc = null;
      if (!processFailure) {
        const detail = stderrTail.trim();
        processFailure = `DSH 启动进程已退出（code=${code}）${detail ? `：${detail}` : ''}`;
      }
      log('dsh exited code=' + code);
    });
    child.unref();
    log(`dsh spawned pid=${child.pid} source=${DSH_LAUNCHER.source}`);
    for (let i = 0; i < 60; i++) {
      await new Promise(r2 => setTimeout(r2, 1000));
      if (await checkPort(800)) {
        log('dsh web ready after ' + (i + 1) + 's');
        return { ok: true, already: false };
      }
      if (processFailure) return { ok: false, error: processFailure };
    }
    return { ok: false, error: '启动超时（60 秒内未就绪）' };
  } catch (e) {
    log('start dsh error: ' + e.message);
    return { ok: false, error: e.message };
  } finally {
    startingDsh = false;
  }
}

async function stopDsh() {
  let target = dshProc ? dshProc.pid : null;
  if (!target) target = await getPortPid(3080);
  if (!target) return { ok: false, error: '未找到 Harness 进程（可能未运行）' };
  try {
    log('stopping harness pid=' + target);
    spawn('taskkill', ['/pid', String(target), '/t', '/f'], { windowsHide: true });
    dshProc = null;
    await new Promise(r => setTimeout(r, 1500));
    return { ok: true };
  } catch (e) {
    log('stop dsh error: ' + e.message);
    return { ok: false, error: e.message };
  }
}

/* ---------- 视图管理 ---------- */

function layoutViews() {
  if (!win) return;
  const [w, h] = win.getContentSize();
  if (webView) webView.setBounds({ x: 0, y: TOOLBAR_H, width: w, height: Math.max(0, h - TOOLBAR_H) });
}

function switchView(name) {
  if (name === currentView) return;
  currentView = name;
  if (webView) {
    webView.setVisible(name === 'web');
    if (name === 'web') {
      // 切到 Harness 界面时总是重新加载，确保显示最新内容
      webLoadFailed = false;
      log('switch to web, reloading');
      webView.webContents.loadURL(WEB_URL);
    }
  }
  log('switch view -> ' + name);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 1000,
    minHeight: 640,
    title: 'harness',
    icon: path.join(__dirname, 'icon.png'),
    backgroundColor: '#0b0e14',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  win.webContents.on('did-finish-load', () => log('main window loaded'));
  win.webContents.on('did-fail-load', (e, code, desc, url) => log('main fail: ' + code + ' ' + desc + ' ' + url));
  // 主窗口直接加载统计页（内含工具栏）
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.on('resize', layoutViews);
  win.on('closed', () => { win = null; });

  try {
    // Harness Web 视图（覆盖切换）
    webView = new WebContentsView({
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    });
    win.contentView.addChildView(webView);
    webView.setVisible(false);
    webView.setBackgroundColor('#0b0e14');
    webView.webContents.on('did-finish-load', () => { webLoadFailed = false; log('web view loaded: ' + webView.webContents.getURL()); });
    webView.webContents.on('did-fail-load', (e, code, desc) => { webLoadFailed = true; log('web view fail: ' + code + ' ' + desc); });
    webView.webContents.loadURL(WEB_URL);

    layoutViews();
    log('window created, web view ready');
  } catch (e) {
    log('view creation error: ' + e.message);
  }
}

/* ---------- IPC ---------- */

ipcMain.handle('stats:load', () => {
  try { return loadAllStats(); } catch (e) { log('stats:load error: ' + e.message); return { error: e.message }; }
});
ipcMain.handle('stats:dir', () => DSH_DIR);
ipcMain.handle('harness:status', () => dshStatus());
ipcMain.handle('harness:start', () => startDsh());
ipcMain.handle('harness:stop', () => stopDsh());
ipcMain.handle('view:switch', (e, name) => { switchView(name); return currentView; });

app.whenReady().then(() => {
  log('app ready');
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}).catch(e => log('whenReady error: ' + e.message));

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
