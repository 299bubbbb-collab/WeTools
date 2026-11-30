const { contextBridge, ipcRenderer } = require('electron')

const invoke = (channel, payload) => ipcRenderer.invoke(channel, payload)
const send = (channel, payload) => ipcRenderer.send(channel, payload)

contextBridge.exposeInMainWorld('smma', {
  windowType: process.env.SMMA_WINDOW || 'overlay',
  version: process.env.SMMA_VERSION || '',

  getConfig: () => invoke('config:get'),
  patchConfig: (patch) => invoke('config:patch', patch),
  getState: () => invoke('state:get'),
  getAppInfo: () => invoke('app:info'),

  selectRegion: () => invoke('capture:select-region'),
  start: () => invoke('session:start'),
  stop: () => invoke('session:stop'),

  analyze: (payload) => invoke('analyze', payload),
  readClipboardImage: () => invoke('ocr:clipboard'),
  readScreenOnce: () => invoke('capture:once'),

  testModel: () => invoke('model:test'),
  copy: (text) => invoke('clipboard:write', text),

  resizeOverlay: (size) => invoke('overlay:resize', size),
  moveOverlay: (pos) => invoke('overlay:move', pos),
  getOverlayPos: () => invoke('overlay:get-pos'),
  collapseOverlay: () => invoke('overlay:collapse'),
  setClickThrough: (on) => invoke('overlay:click-through', on),

  openEditor: () => invoke('overlay:mode', 'editor'),
  backToRing: () => invoke('overlay:mode', 'ring'),

  openControl: () => send('control:open'),
  openOverlay: () => send('overlay:open'),
  hideOverlay: () => send('overlay:hide'),
  quit: () => send('app:quit'),

  checkUpdate: () => invoke('update:check'),
  updateInfo: () => invoke('update:info'),
  openUpdate: (url) => invoke('update:open', url),

  getKb: () => invoke('kb:get'),
  setKb: (kb) => invoke('kb:set', kb),
  resetKb: () => invoke('kb:reset'),

  onState: (cb) => ipcRenderer.on('state', (_, s) => cb(s)),
  onLog: (cb) => ipcRenderer.on('log', (_, l) => cb(l)),
  onMode: (cb) => ipcRenderer.on('mode', (_, m) => cb(m))
})
