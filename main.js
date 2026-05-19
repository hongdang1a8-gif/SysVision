const { app, BrowserWindow, dialog } = require('electron');
const { fork } = require('child_process');
const path = require('path');

const PORT = 3111; // avoid conflict with dev server on 3000
let serverProcess;
let mainWindow;

async function waitForServer(retries = 30) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(`http://localhost:${PORT}/api/health`);
      if (res.ok) return true;
    } catch {}
    await new Promise(r => setTimeout(r, 300));
  }
  return false;
}

function startServer() {
  const serverPath = app.isPackaged
    ? path.join(process.resourcesPath, 'app', 'server.js')
    : path.join(__dirname, 'server.js');

  serverProcess = fork(serverPath, [], {
    env: { ...process.env, PORT: String(PORT) },
    silent: true,
  });

  serverProcess.stdout.on('data', d => process.stdout.write('[server] ' + d));
  serverProcess.stderr.on('data', d => process.stderr.write('[server] ' + d));
  serverProcess.on('error', err => console.error('Server error:', err));
}

async function createWindow() {
  startServer();

  const ready = await waitForServer();
  if (!ready) {
    dialog.showErrorBox('SysVision', 'Could not start local server. Try running as Administrator.');
    app.quit();
    return;
  }

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 860,
    minWidth: 720,
    minHeight: 540,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
    title: 'SysVision',
    backgroundColor: '#0f0f13',
    autoHideMenuBar: true,
  });

  mainWindow.loadURL(`http://localhost:${PORT}`);
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (serverProcess) serverProcess.kill('SIGTERM');
  app.quit();
});

app.on('before-quit', () => {
  if (serverProcess) serverProcess.kill('SIGTERM');
});
