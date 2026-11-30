/**
 * 极简静态服务器：用于浏览器验收浮窗 UI（无需 Electron）。
 * 用法：node scripts/preview-server.js  → 打开 http://localhost:4173/preview/float.html
 * 端口可用环境变量 PORT 覆盖。
 */
const http = require('node:http')
const fs = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '..')
const port = Number(process.env.PORT) || 4173
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
}

const server = http.createServer(function (req, res) {
  let p = decodeURIComponent((req.url || '/').split('?')[0])
  if (p === '/' || p === '') p = '/preview/float.html'
  const file = path.join(root, p)
  if (!file.startsWith(root)) {
    res.writeHead(403)
    return res.end('Forbidden')
  }
  fs.readFile(file, function (err, buf) {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
      return res.end('Not found: ' + p)
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' })
    res.end(buf)
  })
})

server.listen(port, function () {
  console.log('SMMA 预览已启动： http://localhost:' + port + '/preview/float.html')
})
