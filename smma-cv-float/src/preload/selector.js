const { contextBridge, ipcRenderer } = require('electron')

// 选区专用：只暴露最小能力
contextBridge.exposeInMainWorld('selector', {
  done: function (rect) { ipcRenderer.send('selector:result', rect) },
  cancel: function () { ipcRenderer.send('selector:cancel') }
})
