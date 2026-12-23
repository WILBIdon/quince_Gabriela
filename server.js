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

// ===== Confirmaciones: pasan a la hoja de Google. La dirección va en la variable HOJA_URL de Railway, no en el código =====
const HOJA_URL = process.env.HOJA_URL || '';
const visitas = new Map(); // tope por persona, para que nadie llene la hoja de basura
setInterval(() => visitas.clear(), 10 * 60 * 1000).unref();

async function guardar(datos) {
  for (let intento = 1; intento <= 3; intento++) {
    try {
      const r = await fetch(HOJA_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(datos), signal: AbortSignal.timeout(15000) });
      if (r.ok && (await r.text()).trim() === 'ok') return true;
      console.error(`Hoja: respuesta ${r.status} (intento ${intento})`);
    } catch (e) { console.error(`Hoja: ${e.name} (intento ${intento})`); }
    await new Promise(ok => setTimeout(ok, intento * 1500));
  }
  return false;
}

function confirmar(req, res) {
  const responder = (estado, texto) => { if (!res.headersSent) { res.writeHead(estado, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(texto); } };
  if (req.method !== 'POST') return responder(405, 'Solo POST');
  const quien = req.headers['x-real-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress;
  const van = (visitas.get(quien) || 0) + 1; visitas.set(quien, van);
  if (van > 30) return responder(429, 'Demasiados intentos');
  const partes = []; let peso = 0;
  req.on('data', c => { peso += c.length; if (peso > 8192) { responder(413, 'Muy largo'); req.destroy(); } else partes.push(c); });
  req.on('error', () => {});
  req.on('end', async () => {
    let d;
    try { d = JSON.parse(Buffer.concat(partes).toString('utf8')); } catch { return responder(400, 'Datos inválidos'); }
    const limpio = (t, n) => typeof t === 'string' ? t.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, n) : '';
    // el apóstrofo inicial le dice a la hoja "esto es texto": así nadie puede meter fórmulas
    const seguro = (t, n) => { const x = limpio(t, n); return /^[=+\-@']/.test(x) ? "'" + x.slice(0, n - 1) : x; };
    const datos = { nombre: seguro(d && d.nombre, 80), mensaje: seguro(d && d.mensaje, 300) };
    if (!datos.nombre) return responder(400, 'Falta el nombre');
    if (!HOJA_URL) { console.error('Falta la variable HOJA_URL'); return responder(503, 'Hoja sin conectar'); }
    const bien = await guardar(datos);
    responder(bien ? 200 : 502, bien ? 'ok' : 'No se pudo guardar');
  });
}

http.createServer((req, res) => {
  if (req.url.split('?')[0] === '/confirmar') return confirmar(req, res);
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
