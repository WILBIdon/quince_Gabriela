// Servidor estático mínimo, sin dependencias, para Railway.
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg'
};
const PUBLIC = new Set(['/index.html']);

http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const file = path.join(ROOT, 'public', p);
  const legacy = path.join(ROOT, p);
  const target = fs.existsSync(file) && file.startsWith(path.join(ROOT, 'public')) ? file
               : (PUBLIC.has(p) ? legacy : null);
  if (!target || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('No encontrado');
  }
  res.writeHead(200, {
    'Content-Type': TYPES[path.extname(target)] || 'application/octet-stream',
    'Cache-Control': 'public, max-age=300',
    'X-Content-Type-Options': 'nosniff'
  });
  fs.createReadStream(target).pipe(res);
}).listen(PORT, '0.0.0.0', () => console.log('XV Gabriela en puerto ' + PORT));
