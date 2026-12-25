// Opens windows that log the mouse and key events they receive, one per line.
const { app, BrowserWindow } = require('electron')
const { appendFileSync, writeFileSync } = require('node:fs')

const windows = JSON.parse(Buffer.from(process.argv.at(-1), 'base64').toString())
app.setPath('userData', `${windows[0].log}.data`)
app.whenReady().then(() => {
  for (const { title, log, x, y, width, height } of windows) {
    writeFileSync(log, '')
    const window = new BrowserWindow({ x, y, width, height, frame: false, resizable: false, title, webPreferences: { nodeIntegration: true, contextIsolation: false, backgroundThrottling: false } })
    // The time of each click goes to its own file.
    window.webContents.on('console-message', (e) => (e.message.startsWith('at ') ? appendFileSync(`${log}.times`, `${e.message.slice(3)}\n`) : appendFileSync(log, `${e.message}\n`)))
    window.loadURL(
      'data:text/html,' +
        encodeURIComponent(`<title>${title}</title><body style="margin:0;background:#246"><input style="position:fixed;left:10px;top:140px;width:200px;height:26px"><script>
        const log = (s) => console.log(s)
        addEventListener('mousedown', (e) => log('at ' + e.timeStamp))
        addEventListener('mousedown', (e) => log('click ' + e.clientX + ',' + e.clientY + ' ' + e.button + (e.detail > 1 ? ' x' + e.detail : '')))
        addEventListener('contextmenu', (e) => e.preventDefault())
        addEventListener('keydown', (e) => log('key ' + e.code))
        document.querySelector('input').addEventListener('input', (e) => log('text ' + e.target.value))
        log('ready')
      </script>`)
    )
  }
})
