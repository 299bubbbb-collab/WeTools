const { ipcRenderer } = require('electron')

let startX = 0
let startY = 0
let drawing = false
let box = null

const mask = document.getElementById('mask')
const rect = document.getElementById('rect')
const tip = document.getElementById('tip')

function setRect(x, y, w, h) {
  rect.style.left = x + 'px'
  rect.style.top = y + 'px'
  rect.style.width = w + 'px'
  rect.style.height = h + 'px'
  rect.style.display = 'block'
}

window.addEventListener('mousedown', function (e) {
  drawing = true
  startX = e.clientX
  startY = e.clientY
  box = { x: startX, y: startY, w: 0, h: 0 }
  setRect(startX, startY, 0, 0)
  if (tip) tip.style.display = 'none'
})

window.addEventListener('mousemove', function (e) {
  if (!drawing) return
  const x = Math.min(startX, e.clientX)
  const y = Math.min(startY, e.clientY)
  const w = Math.abs(e.clientX - startX)
  const h = Math.abs(e.clientY - startY)
  box = { x: x, y: y, w: w, h: h }
  setRect(x, y, w, h)
})

window.addEventListener('mouseup', function () {
  if (!drawing) return
  drawing = false
  if (box && box.w >= 8 && box.h >= 8) {
    ipcRenderer.send('selector:result', box)
  } else {
    if (tip) tip.style.display = 'block'
  }
})

window.addEventListener('keydown', function (e) {
  if (e.key === 'Escape') ipcRenderer.send('selector:cancel')
})
