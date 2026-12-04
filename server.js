// Jam: una sala compartida por link. El servidor es la fuente de verdad (cola, canción actual, posición)
// y se la manda a todos por SSE; cualquiera con el link puede mandar acciones por POST.
// ponytail: salas en memoria, se pierden al reiniciar el contenedor
const http = require('http'), fs = require('fs'), crypto = require('crypto');
const page = fs.readFileSync(__dirname + '/index.html');
const rooms = new Map();

const pos = r => r.paused ? r.t : r.t + (Date.now() - r.at) / 1000;
const setPos = (r, t, paused) => { r.t = t; r.at = Date.now(); r.paused = paused; };
const snap = r => JSON.stringify({ queue: r.queue, i: r.i, paused: r.paused, t: pos(r) });
const broadcast = r => { const s = `data: ${snap(r)}\n\n`; for (const c of r.clients) c.write(s); };

// oEmbed da el título (de un video o una playlist) y de paso valida que exista y se pueda embeber
async function title(url) {
  try {
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`,
      { signal: AbortSignal.timeout(5000) });
    return res.ok ? String((await res.json()).title).slice(0, 200) : null;
  } catch { return null; }
}
const videoTitle = v => title(`https://www.youtube.com/watch?v=${v}`);
const ID = /^[\w-]{11}$/;
let groups = 0;

// agrega a la cola; si la cola estaba terminada, arranca por lo nuevo
function push(r, items) {
  if (r.i >= r.queue.length && items.length) setPos(r, 0, false);
  r.queue.push(...items.slice(0, 2000 - r.queue.length));
  return items.length > 0;
}

async function apply(r, b) {
  switch (b.op) {
    case 'add': {
      if (!ID.test(b.v) || r.queue.length >= 2000) return false;
      const t = await videoTitle(b.v);
      return !!t && push(r, [{ v: b.v, title: t }]);
    }
    case 'list': { // el cliente saca los ids con el player oficial (getPlaylist); acá validamos y ponemos títulos
      if (!/^[\w-]{10,80}$/.test(b.list) || !Array.isArray(b.vs) || b.vs.length > 200 || !b.vs.every(v => ID.test(v))) return false;
      const g = { id: ++groups, name: await title(`https://www.youtube.com/playlist?list=${b.list}`) || 'Playlist' };
      const items = [];
      for (let k = 0; k < b.vs.length; k += 10) { // de a 10 para no martillar a YouTube
        const ts = await Promise.all(b.vs.slice(k, k + 10).map(videoTitle));
        ts.forEach((t, j) => t && items.push({ v: b.vs[k + j], title: t, g }));
      }
      return push(r, items);
    }
    case 'play': setPos(r, pos(r), false); return true;
    case 'pause': setPos(r, pos(r), true); return true;
    case 'next': // `from` evita que varios clientes salten varias canciones a la vez
      if (b.from === r.i && r.i < r.queue.length) { r.i++; setPos(r, 0, false); }
      return true;
    case 'jump':
      if (!Number.isInteger(b.to) || b.to < 0 || b.to >= r.queue.length) return false;
      r.i = b.to; setPos(r, 0, false); return true;
  }
  return false;
}

const server = http.createServer((req, res) => {
  if (req.url === '/') { res.writeHead(302, { Location: '/r/' + crypto.randomBytes(4).toString('hex') }); return res.end(); }
  const [, kind, id] = req.url.match(/^\/(r|api)\/([\w-]{4,40})$/) || [];
  if (!id) { res.statusCode = 404; return res.end(); }
  if (kind === 'r') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(page); }

  if (!rooms.has(id)) rooms.set(id, { queue: [], i: 0, paused: true, t: 0, at: 0, clients: new Set() });
  const r = rooms.get(id);

  if (req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    res.write(`data: ${snap(r)}\n\n`);
    r.clients.add(res);
    req.on('close', () => r.clients.delete(res));
    return;
  }
  if (req.method !== 'POST') { res.statusCode = 405; return res.end(); }

  let body = '';
  req.on('data', c => { body += c; if (body.length > 8000) req.destroy(); });
  req.on('end', async () => {
    let ok = false;
    try { ok = await apply(r, JSON.parse(body)); } catch {}
    if (ok) broadcast(r);
    res.statusCode = ok ? 204 : 400;
    res.end();
  });
});

// keepalive para que Cloudflare no corte el SSE + limpieza de salas vacías inactivas hace 1 día
setInterval(() => {
  for (const [id, r] of rooms) {
    if (!r.clients.size && Date.now() - r.at > 864e5) rooms.delete(id);
    for (const c of r.clients) c.write(':\n\n');
  }
}, 25000).unref();

if (require.main === module) server.listen(process.env.PORT || 8095);
module.exports = server;
