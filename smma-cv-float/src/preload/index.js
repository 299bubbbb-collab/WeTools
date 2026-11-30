const { contextBridge, ipcRenderer } = require('electron')

const arg = process.argv.find(function (a) { return a.indexOf('--smma-window=') === 0 }) || ''
const windowType = arg.split('=')[1] || 'control'

function on(channel, cb) {
  const handler = function (_event, payload) { cb(payload) }
  ipcRenderer.on(channel, handler)
  return function () { ipcRenderer.removeListener(channel, handler) }
}

contextBridge.exposeInMainWorld('smma', {
  windowType: windowType,
  version: process.env.SMMA_VERSION || '',
  getConfig: function () { return ipcRenderer.invoke('config:get') },
  getState: function () { return ipcRenderer.invoke('state:get') },
  getAppInfo: function () { return ipcRenderer.invoke('app:info') },
  patchConfig: function (patch) { return ipcRenderer.invoke('config:patch', patch) },
  getKb: function () { return ipcRenderer.invoke('kb:get') },
  setKb: function (kb) { return ipcRenderer.invoke('kb:set', kb) },
  resetKb: function () { return ipcRenderer.invoke('kb:reset') },
  selectRegion: function () { return ipcRenderer.invoke('region:select') },
  start: function () { return ipcRenderer.invoke('session:start') },
  stop: function () { return ipcRenderer.invoke('session:stop') },
  analyze: function (text) { return ipcRenderer.invoke('session:analyze', text) },
  copy: function (text) { return ipcRenderer.invoke('clipboard:write', text) },
  setClickThrough: function (v) { return ipcRenderer.invoke('overlay:clickThrough', v) },
  openControl: function () { return ipcRenderer.invoke('window:openControl') },
  openOverlay: function () { return ipcRenderer.invoke('window:openOverlay') },
  hideOverlay: function () { return ipcRenderer.invoke('window:hideOverlay') },
  quit: function () { return ipcRenderer.invoke('app:quit') },
  onState: function (cb) { return on('state', cb) },
  onLog: function (cb) { return on('log', cb) }
})
