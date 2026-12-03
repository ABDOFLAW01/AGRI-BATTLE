const { app, BrowserWindow, session, shell } = require('electron')

const appUrl = 'https://agri-battle.vercel.app/'
const appOrigin = new URL(appUrl).origin

function openExternalUrl(rawUrl) {
  try {
    const url = new URL(rawUrl)
    if (url.protocol === 'https:') void shell.openExternal(url.href)
  } catch {
    // Ignore malformed navigation targets.
  }
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 360,
    minHeight: 560,
    backgroundColor: '#111322',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  window.webContents.setWindowOpenHandler(({ url }) => {
    openExternalUrl(url)
    return { action: 'deny' }
  })

  window.webContents.on('will-navigate', (event, url) => {
    if (new URL(url).origin !== appOrigin) {
      event.preventDefault()
      openExternalUrl(url)
    }
  })

  void window.loadURL(appUrl)
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    let requestingOrigin = ''
    try {
      requestingOrigin = new URL(details.requestingUrl || webContents.getURL()).origin
    } catch {
      callback(false)
      return
    }
    callback(requestingOrigin === appOrigin && permission === 'media')
  })

  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
