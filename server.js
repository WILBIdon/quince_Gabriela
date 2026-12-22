// Servidor estático mínimo, sin dependencias, para Railway. Sirve solo la carpeta /public.
const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const PORT = process.env.PORT || 3000;
const ROOT = path.join(__dirname, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.m4a': 'audio/mp4', '.woff2': 'font/woff2'
};
const TEXTO = new Set(['.html', '.css', '.js', '.json', '.svg']);
const comprimidos = new Map(); // los textos se comprimen una sola vez

function comprimir(target, st, tipo) {
  const clave = `${target}|${st.mtimeMs}|${tipo}`;
  if (!comprimidos.has(clave)) {
    const datos = fs.readFileSync(target);
    comprimidos.set(clave, tipo === 'br' ? zlib.brotliCompressSync(datos) : zlib.gzipSync(datos));
  }
  return comprimidos.get(clave);
}

http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(req.url.split('?')[0]); } catch { p = '/'; }
  if (p === '/') p = '/index.html';
  const target = path.join(ROOT, p);
  if (p.includes('\0') || !target.startsWith(ROOT + path.sep) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('No encontrado');
  }
  const ext = path.extname(target), st = fs.statSync(target);
  const etag = `"${st.size.toString(16)}-${Math.round(st.mtimeMs).toString(16)}"`;
  const cab = {
    'Content-Type': TYPES[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=604800',
    'X-Content-Type-Options': 'nosniff',
    'ETag': etag
  };
  if (TEXTO.has(ext)) cab['Vary'] = 'Accept-Encoding'; else cab['Accept-Ranges'] = 'bytes';
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, cab); return res.end(); }

  if (TEXTO.has(ext)) {
    const acepta = req.headers['accept-encoding'] || '';
    const tipo = /\bbr\b/.test(acepta) ? 'br' : /\bgzip\b/.test(acepta) ? 'gzip' : null;
    const cuerpo = tipo ? comprimir(target, st, tipo) : fs.readFileSync(target);
    if (tipo) cab['Content-Encoding'] = tipo;
    cab['Content-Length'] = cuerpo.length;
    res.writeHead(200, cab);
    return res.end(req.method === 'HEAD' ? undefined : cuerpo);
  }

  // iPhone pide los videos por partes: sin esto no los reproduce
  let ini = 0, fin = st.size - 1, estado = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && (m[1] || m[2])) {
    if (m[1]) { ini = +m[1]; if (m[2]) fin = Math.min(fin, +m[2]); } else ini = Math.max(0, st.size - +m[2]);
    if (ini > fin) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
    estado = 206; cab['Content-Range'] = `bytes ${ini}-${fin}/${st.size}`;
  }
  cab['Content-Length'] = fin - ini + 1;
  res.writeHead(estado, cab);
  if (req.method === 'HEAD') return res.end();
  const flujo = fs.createReadStream(target, { start: ini, end: fin });
  flujo.on('error', () => res.destroy());
  res.on('close', () => flujo.destroy());
  flujo.pipe(res);
}).listen(PORT, '0.0.0.0', () => console.log('XV Gabriela en puerto ' + PORT));
