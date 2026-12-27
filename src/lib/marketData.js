const WS_URL = () => {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}/ws?streams=`;
};

async function api(path, params = {}) {
  const url = new URL(`/api/market${path}`, location.origin);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
  }
  const res = await fetch(url);
  if (!res.ok) {
    let msg = `Proveedor de mercado HTTP ${res.status}`;
    try {
      const body = await res.json();
      if (body?.error) msg = body.error;
    } catch { /* ignore */ }
    throw new Error(msg);
  }
  return res.json();
}

let exchangeInfoPromise = null;
export function getExchangeInfo() {
  if (!exchangeInfoPromise) {
    exchangeInfoPromise = api('/v1/exchangeInfo').catch((err) => {
      exchangeInfoPromise = null;
      throw err;
    });
  }
  return exchangeInfoPromise;
}

export const marketApi = {
  getExchangeInfo,
  getKlines: (symbol, interval, limit = 200) => api('/v1/klines', { symbol, interval, limit }),
  getDepth: (symbol, limit = 20) => api('/v1/depth', { symbol, limit }),
  getTrades: (symbol, limit = 30) => api('/v1/trades', { symbol, limit }),
  getTicker24hr: (symbol) => api('/v1/ticker/24hr', { symbol }),
  getTickerPrice: (symbol) => api('/v1/ticker/price', { symbol }),
  getPremiumIndex: (symbol) => api('/v1/premiumIndex', { symbol }),
};

export function parseKline(raw) {
  return {
    time: raw[0],
    open: Number(raw[1]),
    high: Number(raw[2]),
    low: Number(raw[3]),
    close: Number(raw[4]),
    volume: Number(raw[5]),
    closeTime: raw[6],
    closed: false,
  };
}

export function symbolMeta(exchangeInfo, symbol) {
  const info = exchangeInfo?.symbols?.find((s) => s.symbol === symbol);
  if (!info) {
    return {
      symbol,
      pricePrecision: 2,
      quantityPrecision: 3,
      tickSize: 0.01,
      stepSize: 0.001,
      minQty: 0.001,
      maxLeverage: 20,
      status: 'TRADING',
    };
  }
  const priceFilter = info.filters?.find((f) => f.filterType === 'PRICE_FILTER');
  const lotFilter = info.filters?.find((f) => f.filterType === 'MARKET_LOT_SIZE') ||
                    info.filters?.find((f) => f.filterType === 'LOT_SIZE');
  const leverage = info.leverageFilter?.maxLeverage || 20;
  return {
    symbol: info.symbol,
    baseAsset: info.baseAsset,
    quoteAsset: info.quoteAsset,
    pricePrecision: info.pricePrecision ?? 2,
    quantityPrecision: info.quantityPrecision ?? 3,
    tickSize: Number(priceFilter?.tickSize || 0.01),
    stepSize: Number(lotFilter?.stepSize || 0.001),
    minQty: Number(lotFilter?.minQty || 0.001),
    maxLeverage: Number(leverage),
    status: info.status,
  };
}

/**
 * Combina WebSocket en tiempo real con sondeo REST de respaldo.
 * Así la gráfica y los precios siguen vivos aunque algún stream WS no emita.
 */
export class MarketStream {
  constructor({ symbol, interval, onKline, onCandleUpdate, onDepth, onTrades, onTicker, onStatus }) {
    this.symbol = symbol;
    this.interval = interval;
    this.cb = { onKline, onCandleUpdate, onDepth, onTrades, onTicker, onStatus };
    this.ws = null;
    this.timers = [];
    this.stopped = false;
    this.retryDelay = 1000;
    this.klineReceived = false;
  }

  async start() {
    this.stopped = false;
    const sym = this.symbol.toLowerCase();
    const streams = [
      `${sym}@depth20@100ms`,
      `${sym}@aggTrade`,
      `${sym}@markPrice@1s`,
      `${sym}@kline_${this.interval}`,
    ].join('/');
    this.streams = streams;

    try {
      const raw = await marketApi.getKlines(this.symbol, this.interval, 300);
      if (this.stopped) return;
      this.cb.onKline?.(raw.map(parseKline));
    } catch (err) {
      this.cb.onStatus?.({ error: err.message });
    }

    this.connectWs(WS_URL() + streams);
    this.poll(async () => {
      const raw = await marketApi.getKlines(this.symbol, this.interval, 2);
      if (!this.stopped && raw.length) {
        const candle = parseKline(raw[raw.length - 1]);
        this.cb.onCandleUpdate?.(candle);
        if (!this.klineReceived) this.cb.onStatus?.({ wsFallback: true });
      }
    }, 2000);

    this.poll(async () => {
      const [ticker, premium] = await Promise.all([
        marketApi.getTicker24hr(this.symbol),
        marketApi.getPremiumIndex(this.symbol),
      ]);
      if (!this.stopped) this.cb.onTicker?.({ ticker, premium });
    }, 4000, true);

    this.poll(async () => {
      const depth = await marketApi.getDepth(this.symbol, 20);
      if (!this.stopped) this.cb.onDepth?.({ bids: depth.bids, asks: depth.asks, fromRest: true });
    }, 5000, true);

    this.poll(async () => {
      const trades = await marketApi.getTrades(this.symbol, 25);
      if (!this.stopped) {
        this.cb.onTrades?.(trades.map((t) => ({
          id: t.id, price: Number(t.price), qty: Number(t.qty),
          time: t.time, isBuyerMaker: t.isBuyerMaker,
        })), true);
      }
    }, 4000, true);
  }

  poll(fn, ms, immediate = false) {
    if (immediate) fn().catch((err) => this.cb.onStatus?.({ error: err.message }));
    const id = setInterval(() => fn().catch(() => {}), ms);
    this.timers.push(id);
  }

  connectWs(url) {
    if (this.stopped) return;
    this.cb.onStatus?.({ ws: 'connecting' });
    let ws;
    try {
      ws = new WebSocket(url);
    } catch (err) {
      this.cb.onStatus?.({ ws: 'error', error: err.message });
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      this.retryDelay = 1000;
      this.cb.onStatus?.({ ws: 'connected' });
    };

    ws.onmessage = (event) => {
      let msg;
      try { msg = JSON.parse(event.data); } catch { return; }
      const stream = msg.stream || '';
      const data = msg.data || msg;
      if (stream.includes('@depth')) {
        this.cb.onDepth?.({ bids: data.b, asks: data.a, fromRest: false });
      } else if (stream.includes('@aggTrade')) {
        this.cb.onTrades?.([{
          id: data.a, price: Number(data.p), qty: Number(data.q),
          time: data.T, isBuyerMaker: data.m,
        }], false);
      } else if (stream.includes('@markPrice')) {
        this.cb.onTicker?.({ premium: { markPrice: data.p, indexPrice: data.i, lastFundingRate: data.r, nextFundingTime: data.T }, ws: true });
      } else if (stream.includes('@kline')) {
        this.klineReceived = true;
        const k = data.k;
        this.cb.onCandleUpdate?.({
          time: k.t, open: Number(k.o), high: Number(k.h),
          low: Number(k.l), close: Number(k.c), volume: Number(k.v),
          closeTime: k.T, closed: k.x,
        });
      }
    };

    ws.onerror = () => this.cb.onStatus?.({ ws: 'error' });
    ws.onclose = () => {
      this.cb.onStatus?.({ ws: 'disconnected' });
      if (!this.stopped) this.scheduleReconnect();
    };
  }

  scheduleReconnect() {
    const delay = this.retryDelay;
    this.retryDelay = Math.min(this.retryDelay * 2, 10_000);
    this.timers.push(setTimeout(() => this.connectWs(WS_URL() + this.streams), delay));
  }

  stop() {
    this.stopped = true;
    for (const id of this.timers) clearTimeout(id);
    for (const id of this.timers) clearInterval(id);
    this.timers = [];
    if (this.ws) {
      this.ws.onclose = null;
      this.ws.close();
      this.ws = null;
    }
  }
}
