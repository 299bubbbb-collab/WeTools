const fs = require('node:fs')
const path = require('node:path')
const { app, screen, desktopCapturer, BrowserWindow, ipcMain } = require('electron')

function tmpDir() {
  const dir = path.join(app.getPath('temp'), 'smma-cv-float')
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  return dir
}

/**
 * 打开全屏遮罩让用户框选区域。
 * @returns {Promise<null|{displayId:number,x:number,y:number,width:number,height:number,scaleFactor:number}>}
 */
function selectRegion(parent) {
  return new Promise(function (resolve) {
    const display = parent && !parent.isDestroyed()
      ? screen.getDisplayMatching(parent.getBounds())
      : screen.getPrimaryDisplay()

    const win = new BrowserWindow({
      x: display.bounds.x,
      y: display.bounds.y,
      width: display.bounds.width,
      height: display.bounds.height,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      hasShadow: false,
      alwaysOnTop: true,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: path.join(__dirname, '../preload/selector.js'),
        contextIsolation: true,
        nodeIntegration: false
      }
    })
    win.setAlwaysOnTop(true, 'screen-saver')
    win.loadFile(path.join(__dirname, '../renderer/selector/index.html'))

    let done = false
    const finish = function (value) {
      if (done) return
      done = true
      ipcMain.removeListener('selector:result', onResult)
      if (!win.isDestroyed()) win.close()
      resolve(value)
    }
    const onResult = function (event, rect) {
      if (event.sender !== win.webContents) return
      if (!rect || rect.width < 8 || rect.height < 8) return finish(null)
      finish({
        displayId: display.id,
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        scaleFactor: display.scaleFactor
      })
    }
    ipcMain.on('selector:result', onResult)
    ipcMain.once('selector:cancel', function () { finish(null) })
    win.on('closed', function () { if (!done) { done = true; ipcMain.removeListener('selector:result', onResult); resolve(null) } })
  })
}

/** 按 DIP 区域抓屏并裁切，返回 PNG 临时文件 + 像素尺寸 */
async function captureRegion(region) {
  if (!region) throw new Error('尚未选择识别区域')
  const displays = screen.getAllDisplays()
  const display = displays.find(function (d) { return d.id === region.displayId }) || screen.getPrimaryDisplay()
  const scale = display.scaleFactor || 1
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: {
      width: Math.round(display.size.width * scale),
      height: Math.round(display.size.height * scale)
    }
  })
  const source = sources.find(function (s) { return String(s.display_id) === String(display.id) }) || sources[0]
  if (!source) throw new Error('无法获取屏幕画面')

  let image = source.thumbnail
  if (image.isEmpty()) throw new Error('捕获画面为空')

  const crop = {
    x: Math.max(0, Math.round(region.x * scale)),
    y: Math.max(0, Math.round(region.y * scale)),
    width: Math.round(region.width * scale),
    height: Math.round(region.height * scale)
  }
  const size = image.getSize()
  crop.width = Math.min(crop.width, size.width - crop.x)
  crop.height = Math.min(crop.height, size.height - crop.y)
  if (crop.width <= 0 || crop.height <= 0) throw new Error('识别区域超出屏幕范围')

  image = image.crop(crop)
  const file = path.join(tmpDir(), 'shot-' + Date.now() + '.png')
  fs.writeFileSync(file, image.toPNG())
  return { file: file, width: crop.width, height: crop.height }
}

module.exports = { selectRegion, captureRegion }
