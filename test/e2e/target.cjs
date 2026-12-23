// A window that logs the mouse and key events it receives, one per line.
const { app, BrowserWindow } = require('electron')
const { appendFileSync, writeFileSync } = require('node:fs')

const [name, log, x, y, width, height] = process.argv.slice(-6)
app.setPath('userData', `${log}.data`)
writeFileSync(log, '')
app.whenReady().then(() => {
  const window = new BrowserWindow({ x: +x, y: +y, width: +width, height: +height, frame: false, acceptFirstMouse: !!process.env.FIRST_MOUSE, resizable: false, title: name, webPreferences: { nodeIntegration: true, contextIsolation: false, backgroundThrottling: false } })
  window.webContents.on('console-message', (e) => appendFileSync(log, `${e.message}\n`))
  window.loadURL(
    'data:text/html,' +
      encodeURIComponent(`<title>${name}</title><body style="margin:0;background:#246"><script>
        const log = (s) => console.log(s)
        addEventListener('mousedown', (e) => log('click ' + e.clientX + ',' + e.clientY + ' ' + e.button + (e.detail > 1 ? ' x' + e.detail : '')))
        addEventListener('contextmenu', (e) => e.preventDefault())
        addEventListener('keydown', (e) => log('key ' + e.code))
        log('ready')
      </script>`)
  )
})
