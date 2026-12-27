import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 3001);

// Proveedor público de datos de mercado, configurado en .env / variables de entorno
const MARKET_API_BASE = (process.env.MARKET_API_BASE || '').replace(/\/$/, '');
const MARKET_API_PATH = process.env.MARKET_API_PATH || '/fapi';
const MARKET_WS_BASE = (process.env.MARKET_WS_BASE || '').replace(/\/$/, '');
if (!MARKET_API_BASE || !MARKET_WS_BASE) {
  console.error('Falta configurar MARKET_API_BASE y MARKET_WS_BASE en .env (ver .env.example)');
  process.exit(1);
}

const ALLOWED_PATHS = [
  /^\/v1\/exchangeInfo$/,
  /^\/v1\/time$/,
  /^\/v1\/ticker\/24hr$/,
  /^\/v1\/ticker\/price$/,
  /^\/v1\/klines$/,
  /^\/v1\/depth$/,
  /^\/v1\/trades$/,
  /^\/v1\/aggTrades$/,
  /^\/v1\/premiumIndex$/,
  /^\/v1\/fundingRate$/,
];

const app = express();
app.disable('x-powered-by');

let infoCache = { data: null, at: 0 };

async function proxyMarket(req, res) {
  const subPath = '/' + String(req.params[0] || '').replace(/^\/+/, '');
  if (!ALLOWED_PATHS.some((re) => re.test(subPath))) {
    return res.status(403).json({ error: 'Ruta de mercado no permitida' });
  }

  if (subPath === '/v1/exchangeInfo' && infoCache.data && Date.now() - infoCache.at < 5 * 60_000) {
    res.set('Cache-Control', 'no-store');
    return res.json(infoCache.data);
  }

  const url = new URL(MARKET_API_BASE + MARKET_API_PATH + subPath);
  for (const [key, value] of Object.entries(req.query)) {
    if (typeof value === 'string' || typeof value === 'number') url.searchParams.set(key, String(value));
  }

  try {
    const upstream = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    const text = await upstream.text();
    res.set('Cache-Control', 'no-store');
    if (!upstream.ok) {
      console.error(`[market] HTTP ${upstream.status} en ${subPath}`);
      return res.status(502).json({ error: 'El proveedor de datos de mercado no está disponible' });
    }
    res.status(200);
    res.set('Content-Type', upstream.headers.get('content-type') || 'application/json');
    if (subPath === '/v1/exchangeInfo') {
      try { infoCache = { data: JSON.parse(text), at: Date.now() }; } catch { /* ignore */ }
    }
    res.send(text);
  } catch (err) {
    console.error(`[market] error de red en ${subPath}:`, err.message);
    res.status(502).json({ error: 'No se pudo conectar con el proveedor de datos de mercado' });
  }
}

app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.get('/api/market/*', proxyMarket);

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(ROOT, 'dist')));
  app.get('*', (_req, res) => res.sendFile(path.join(ROOT, 'dist', 'index.html')));
}

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`API de mercado en http://localhost:${PORT}`);
});

// Proxy WebSocket transparente hacia el proveedor de streams
const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (request, socket, head) => {
  const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
  if (url.pathname !== '/ws') {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(request, socket, head, (client) => {
    const upstreamUrl = MARKET_WS_BASE + (url.searchParams.has('streams')
      ? '/stream' + url.search
      : '/ws' + url.search);
    const upstream = new WebSocket(upstreamUrl);

    client.on('message', (data) => {
      if (upstream.readyState === WebSocket.OPEN) upstream.send(data);
    });
    upstream.on('message', (data) => {
      if (client.readyState === WebSocket.OPEN) client.send(data.toString());
    });
    upstream.on('error', (err) => {
      console.error('[ws] error:', err.message);
      client.close(1011, 'Upstream error');
    });
    upstream.on('close', () => client.close());
    client.on('close', () => {
      if (upstream.readyState === WebSocket.OPEN || upstream.readyState === WebSocket.CONNECTING) upstream.close();
    });
  });
});
