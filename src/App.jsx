import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { marketApi, MarketStream, symbolMeta } from './lib/marketData.js';
import {
  placeOrder, checkOrders, cancelOrder, cancelAllOrders, closePosition,
  setPositionTpSl, updateLeverage, availableBalance, equity,
} from './lib/engine.js';
import { analyzeMarket } from './lib/bot.js';
import { loadAccount, saveAccount, resetAccount, loadBotConfig, saveBotConfig, loadPrefs, savePrefs } from './lib/storage.js';
import { fmt, fmtPrice, fmtUsdt, fmtTime } from './lib/format.js';

import TopBar from './components/TopBar.jsx';
import MarketStrip from './components/MarketStrip.jsx';
import ChartPanel from './components/ChartPanel.jsx';
import OrderBook from './components/OrderBook.jsx';
import RecentTrades from './components/RecentTrades.jsx';
import OrderForm from './components/OrderForm.jsx';
import BotPanel from './components/BotPanel.jsx';
import { PositionsPanel, OpenOrdersPanel, HistoryPanel, AnalysisPanel } from './components/BottomPanels.jsx';
import ResetAccountModal from './components/ResetAccountModal.jsx';

const DEFAULT_FORM = {
  side: 'BUY', type: 'MARKET', qty: '', price: '', stopPrice: '',
  leverage: 10, reduceOnly: false, takeProfit: '', stopLoss: '',
};

const INTERVAL_MS = {
  '1m': 60_000, '5m': 300_000, '15m': 900_000,
  '1h': 3_600_000, '4h': 14_400_000, '1d': 86_400_000,
};

function buildMarkets(market) {
  const marks = { ...(market.otherMarks || {}) };
  if (market.symbol) {
    marks[market.symbol] = {
      mark: market.mark || market.last,
      last: market.last,
      bestBid: market.bestBid,
      bestAsk: market.bestAsk,
    };
  }
  return marks;
}

function mergeTrades(current, incoming) {
  const map = new Map();
  for (const t of [...incoming, ...current]) {
    if (!map.has(t.id)) map.set(t.id, t);
  }
  return [...map.values()].sort((a, b) => b.time - a.time || b.id - a.id).slice(0, 30);
}

export default function App() {
  const prefs = useMemo(() => loadPrefs(), []);
  const [exchangeInfo, setExchangeInfo] = useState(null);
  const [symbol, setSymbol] = useState(prefs.symbol);
  const [interval, setChartInterval] = useState(prefs.interval);
  const [account, setAccount] = useState(() => loadAccount());
  const [botConfig, setBotConfig] = useState(() => loadBotConfig());
  const [form, setForm] = useState(() => ({ ...DEFAULT_FORM, leverage: prefs.leverage }));
  const [formError, setFormError] = useState('');
  const [autofilled, setAutofilled] = useState({});
  const [candles, setCandles] = useState([]);
  const [connection, setConnection] = useState({ ws: 'connecting', error: null });
  const [market, setMarket] = useState({
    symbol: prefs.symbol, mark: 0, last: 0, bestBid: 0, bestAsk: 0,
    ticker: null, premium: null, depth: { bids: [], asks: [] }, trades: [], otherMarks: {},
  });
  const [botResult, setBotResult] = useState(null);
  const [botLogs, setBotLogs] = useState([]);
  const [autoFill, setAutoFill] = useState(false);
  const [botBusy, setBotBusy] = useState(false);
  const [showIndicators, setShowIndicators] = useState(true);
  const [rightTab, setRightTab] = useState('order');
  const [bottomTab, setBottomTab] = useState('positions');
  const [toasts, setToasts] = useState([]);
  const [resetOpen, setResetOpen] = useState(false);

  const accountRef = useRef(account);
  const marketRef = useRef(market);
  const candlesRef = useRef(candles);
  const botConfigRef = useRef(botConfig);
  const formRef = useRef(form);
  const autoFillRef = useRef(autoFill);
  const lastSignalRef = useRef('WAIT');
  const wsDepthAtRef = useRef(0);
  const lastDepthPaintRef = useRef(0);
  const lastTradesPaintRef = useRef(0);
  const lastCheckRef = useRef(0);
  const toastTimerRef = useRef({});
  const symbolRef = useRef(symbol);
  const intervalRef = useRef(interval);
  const lastBucketRef = useRef(0);

  accountRef.current = account;
  marketRef.current = market;
  candlesRef.current = candles;
  botConfigRef.current = botConfig;
  formRef.current = form;
  autoFillRef.current = autoFill;
  symbolRef.current = symbol;
  intervalRef.current = interval;

  const meta = useMemo(() => symbolMeta(exchangeInfo, symbol), [exchangeInfo, symbol]);
  const metaRef = useRef(meta);
  metaRef.current = meta;
  const metaFor = useCallback((sym) => symbolMeta(exchangeInfo, sym), [exchangeInfo]);

  const pushToast = useCallback((toast) => {
    const id = `${Date.now()}_${Math.random()}`;
    setToasts((prev) => [...prev.slice(-3), { id, ...toast }]);
    toastTimerRef.current[id] = setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5200);
  }, []);

  useEffect(() => {
    marketApi.getExchangeInfo()
      .then(setExchangeInfo)
      .catch((err) => setConnection((c) => ({ ...c, error: `No se pudo cargar el mercado: ${err.message}` })));
  }, []);

  useEffect(() => { savePrefs({ symbol, interval, leverage: form.leverage }); }, [symbol, interval, form.leverage]);
  useEffect(() => { saveBotConfig(botConfig); }, [botConfig]);

  // Stream de mercado real + respaldo REST
  useEffect(() => {
    setCandles([]);
    candlesRef.current = [];
    setBotResult(null);
    lastSignalRef.current = 'WAIT';
    setMarket((prev) => ({
      ...prev, symbol, mark: 0, last: 0, bestBid: 0, bestAsk: 0,
      ticker: null, premium: null, depth: { bids: [], asks: [] }, trades: [],
    }));

    const stream = new MarketStream({
      symbol,
      interval,
      onKline: (raw) => {
        candlesRef.current = raw;
        setCandles(raw);
      },
      onCandleUpdate: (c) => {
        const prev = candlesRef.current;
        const last = prev[prev.length - 1];
        let next;
        if (last && Math.floor(last.time / 1000) === Math.floor(c.time / 1000)) {
          next = [...prev.slice(0, -1), c];
        } else if (last && c.time < last.time) {
          return;
        } else {
          next = [...prev.slice(-299), c];
        }
        candlesRef.current = next;
        setCandles(next);
      },
      onDepth: ({ bids, asks, fromRest }) => {
        if (fromRest && Date.now() - wsDepthAtRef.current < 3000) return;
        if (!fromRest) wsDepthAtRef.current = Date.now();
        const now = Date.now();
        if (now - lastDepthPaintRef.current < 150 && !fromRest) return;
        lastDepthPaintRef.current = now;
        const bestBid = bids?.length ? Number(bids[0][0]) : 0;
        const bestAsk = asks?.length ? Number(asks[0][0]) : 0;
        setMarket((prev) => ({
          ...prev,
          depth: { bids: bids || [], asks: asks || [] },
          bestBid: bestBid || prev.bestBid,
          bestAsk: bestAsk || prev.bestAsk,
          last: bestBid && bestAsk ? prev.last : prev.last,
        }));
      },
      onTrades: (items, fromRest) => {
        const now = Date.now();
        if (now - lastTradesPaintRef.current < 250) return;
        lastTradesPaintRef.current = now;
        setMarket((prev) => ({
          ...prev,
          trades: mergeTrades(prev.trades, items),
          last: items[0]?.price || prev.last,
          mark: fromRest ? prev.mark : (items[0]?.price || prev.mark),
        }));
      },
      onTicker: ({ ticker, premium }) => {
        setMarket((prev) => ({
          ...prev,
          ticker: ticker || prev.ticker,
          premium: premium || prev.premium,
          mark: Number(premium?.markPrice) || Number(ticker?.lastPrice) || prev.mark,
          last: Number(ticker?.lastPrice) || prev.last,
        }));
      },
      onStatus: (s) => setConnection((c) => ({ ...c, ...s })),
    });
    stream.start();
    return () => stream.stop();
  }, [symbol, interval]);

  // Precios mark de otros símbolos con posiciones abiertas
  useEffect(() => {
    const id = setInterval(async () => {
      const others = [...new Set(Object.keys(accountRef.current.positions).filter((s) => s !== symbol))];
      if (!others.length) return;
      const updates = {};
      await Promise.all(others.map(async (s) => {
        try {
          const p = await marketApi.getTickerPrice(s);
          updates[s] = { mark: Number(p.price), last: Number(p.price) };
        } catch { /* ignore */ }
      }));
      if (Object.keys(updates).length) {
        setMarket((prev) => ({ ...prev, otherMarks: { ...prev.otherMarks, ...updates } }));
      }
    }, 6000);
    return () => clearInterval(id);
  }, [symbol]);

  const available = useMemo(
    () => availableBalance(account, buildMarkets(market)),
    [account, market],
  );
  const availableRef = useRef(available);
  availableRef.current = available;

  const autofillForm = useCallback((draft) => {
    if (!draft) return;
    const stamp = Date.now();
    const fields = ['side', 'type', 'qty', 'leverage', 'takeProfit', 'stopLoss', 'reduceOnly'];
    setForm({
      side: draft.side,
      type: draft.type,
      qty: String(draft.qty),
      price: draft.price != null ? String(draft.price) : '',
      stopPrice: draft.stopPrice != null ? String(draft.stopPrice) : '',
      leverage: draft.leverage,
      takeProfit: draft.takeProfit != null ? String(draft.takeProfit) : '',
      stopLoss: draft.stopLoss != null ? String(draft.stopLoss) : '',
      reduceOnly: Boolean(draft.reduceOnly),
    });
    if (draft.price) fields.push('price');
    if (draft.stopPrice) fields.push('stopPrice');
    setAutofilled(Object.fromEntries(fields.map((f) => [f, stamp])));
    setFormError('');
    setRightTab('order');
    const base = metaRef.current?.baseAsset || draft.symbol.replace('USDT', '');
    pushToast({
      type: 'success',
      title: 'Formulario rellenado por el bot',
      body: `${draft.side === 'BUY' ? 'LARGO' : 'CORTO'} ${draft.qty} ${base} · ${draft.leverage}x · ${draft.type}. Revisa y confirma manualmente.`,
    });
    setTimeout(() => {
      setAutofilled((prev) => {
        const next = { ...prev };
        for (const f of fields) if (next[f] === stamp) delete next[f];
        return next;
      });
    }, 4500);
  }, [pushToast]);

  const runAnalysis = useCallback((doAutofill = false) => {
    const res = analyzeMarket(candlesRef.current, botConfigRef.current, {
      symbol,
      meta: metaRef.current,
      availableBalance: availableRef.current,
    });
    setBotResult(res);
    setBotLogs((prev) => [
      { time: fmtTime(Date.now()), signal: res.signal, text: res.reason },
      ...prev.slice(0, 19),
    ]);
    lastSignalRef.current = res.signal;
    if (doAutofill && res.draft) autofillForm(res.draft);
    return res;
  }, [symbol, autofillForm]);

  // Comprobación periódica de órdenes límite, stops, TP/SL, liquidaciones y cierre de vela
  useEffect(() => {
    lastBucketRef.current = Math.floor(Date.now() / (INTERVAL_MS[interval] || 900_000));
    const id = setInterval(() => {
      const now = Date.now();
      if (now - lastCheckRef.current < 280) return;
      lastCheckRef.current = now;

      const bucketMs = INTERVAL_MS[intervalRef.current] || 900_000;
      const bucket = Math.floor(now / bucketMs);
      if (bucket !== lastBucketRef.current) {
        lastBucketRef.current = bucket;
        if (autoFillRef.current && candlesRef.current.length) {
          const prevSignal = lastSignalRef.current;
          marketApi.getKlines(symbolRef.current, intervalRef.current, 2)
            .then((raw) => {
              if (!raw.length || symbolRef.current !== marketRef.current.symbol) return;
              const r = raw[raw.length - 1];
              const c = {
                time: r[0], open: Number(r[1]), high: Number(r[2]),
                low: Number(r[3]), close: Number(r[4]), volume: Number(r[5]),
                closeTime: r[6], closed: false,
              };
              const prev = candlesRef.current;
              const last = prev[prev.length - 1];
              const next = last && Math.floor(last.time / 1000) === Math.floor(c.time / 1000)
                ? [...prev.slice(0, -1), c] : [...prev.slice(-299), c];
              candlesRef.current = next;
              setCandles(next);
              const res = runAnalysis(false);
              if (res.signal !== 'WAIT' && res.signal !== prevSignal) autofillForm(res.draft);
            })
            .catch(() => {});
        }
      }

      const marks = buildMarkets(marketRef.current);
      const res = checkOrders(accountRef.current, marks, now);
      if (res.changed) {
        accountRef.current = res.state;
        setAccount(res.state);
        saveAccount(res.state);
        for (const ev of res.events || []) {
          if (ev.type === 'liquidation') {
            pushToast({ type: 'error', title: `Liquidación · ${ev.symbol}`, body: `Pérdida de margen: ${fmtUsdt(ev.pnl)}` });
          } else if (ev.type === 'closed' && ev.note) {
            pushToast({ type: ev.pnl >= 0 ? 'success' : 'error', title: `${ev.note} · ${ev.symbol}`, body: `PnL: ${fmtUsdt(ev.pnl)}` });
          } else if (ev.type === 'open' || ev.type === 'flip') {
            pushToast({ type: 'success', title: `Orden ejecutada · ${ev.symbol}`, body: `${ev.side} ${ev.qty} @ ${fmtPrice(ev.price, metaFor(ev.symbol)?.pricePrecision ?? 2)}` });
          }
        }
      }
    }, 300);
    return () => clearInterval(id);
  }, [pushToast, metaFor, interval, runAnalysis, autofillForm]);

  const handleAnalyze = async (doAutofill) => {
    setBotBusy(true);
    try {
      if (!candlesRef.current.length) {
        const raw = await marketApi.getKlines(symbol, interval, 300);
        const parsed = raw.map((r) => ({
          time: r[0], open: Number(r[1]), high: Number(r[2]),
          low: Number(r[3]), close: Number(r[4]), volume: Number(r[5]), closeTime: r[6], closed: false,
        }));
        candlesRef.current = parsed;
        setCandles(parsed);
      }
      runAnalysis(doAutofill);
    } catch (err) {
      pushToast({ type: 'error', title: 'Error al analizar', body: err.message });
    } finally {
      setBotBusy(false);
    }
  };

  const submitOrder = () => {
    const marketData = {
      bestAsk: marketRef.current.bestAsk,
      bestBid: marketRef.current.bestBid,
      marks: buildMarkets(marketRef.current),
    };
    const draft = {
      ...formRef.current,
      symbol,
      takeProfit: formRef.current.takeProfit ? Number(formRef.current.takeProfit) : null,
      stopLoss: formRef.current.stopLoss ? Number(formRef.current.stopLoss) : null,
    };
    const res = placeOrder(accountRef.current, draft, marketData, metaRef.current);
    if (res.error) {
      setFormError(res.error);
      return;
    }
    setFormError('');
    accountRef.current = res.state;
    setAccount(res.state);
    saveAccount(res.state);
    setForm((f) => ({ ...f, qty: '', takeProfit: '', stopLoss: '' }));
    if (res.event?.type === 'order') {
      pushToast({ type: 'success', title: 'Orden colocada', body: `${draft.type} ${draft.side} ${draft.qty} ${metaRef.current?.baseAsset || ''}` });
    } else if (res.event) {
      pushToast({ type: 'success', title: 'Orden ejecutada', body: `Precio real ${fmtPrice(res.event.price ?? draft.price, metaRef.current?.pricePrecision ?? 2)}` });
    }
  };

  const updateAccountState = (next) => {
    accountRef.current = next;
    setAccount(next);
    saveAccount(next);
  };

  const handleClosePosition = (sym) => {
    const m = marketRef.current;
    const otherMarks = sym === symbol ? {} : (m.otherMarks?.[sym] || {});
    const res = closePosition(accountRef.current, sym, {
      bestBid: otherMarks.last || (sym === symbol ? m.bestBid : 0),
      bestAsk: otherMarks.last || (sym === symbol ? m.bestAsk : 0),
      marks: buildMarkets(m),
    });
    if (res.error) return pushToast({ type: 'error', title: 'No se pudo cerrar', body: res.error });
    updateAccountState(res.state);
    pushToast({ type: 'success', title: `Posición cerrada · ${sym}`, body: `PnL: ${fmtUsdt(res.event?.pnl || 0)}` });
  };

  const handleReset = (amount) => {
    const fresh = resetAccount(amount);
    updateAccountState(fresh);
    setFormError('');
    setResetOpen(false);
    pushToast({ type: 'success', title: 'Cuenta reiniciada', body: `Saldo simulado restablecido a ${fmtUsdt(amount)}` });
  };

  const position = account.positions[symbol] || null;
  const eq = equity(account, buildMarkets(market));
  const signal = botResult?.signal || 'WAIT';

  return (
    <div className="app">
      <TopBar
        exchangeInfo={exchangeInfo} symbol={symbol} onSymbolChange={setSymbol}
        connection={connection} account={account} marks={buildMarkets(market)}
        onReset={() => setResetOpen(true)}
      />
      <MarketStrip symbol={symbol} market={market} meta={meta} />

      <main className="workspace">
        <div className="col">
          <ChartPanel
            symbol={symbol} interval={interval} onIntervalChange={setChartInterval}
            candles={candles} meta={meta} position={position}
            botConfig={botConfig} showIndicators={showIndicators}
            onToggleIndicators={() => setShowIndicators((v) => !v)}
            markPrice={market.mark}
          />
          <section className="panel bottom-panel">
            <div className="tabs">
              <button className={`tab ${bottomTab === 'positions' ? 'active' : ''}`} onClick={() => setBottomTab('positions')}>
                Posiciones <span className="tab-badge">{Object.keys(account.positions).length}</span>
              </button>
              <button className={`tab ${bottomTab === 'orders' ? 'active' : ''}`} onClick={() => setBottomTab('orders')}>
                Órdenes abiertas <span className="tab-badge">{account.openOrders.length}</span>
              </button>
              <button className={`tab ${bottomTab === 'history' ? 'active' : ''}`} onClick={() => setBottomTab('history')}>
                Historial <span className="tab-badge">{account.history.length}</span>
              </button>
              <button className={`tab ${bottomTab === 'analysis' ? 'active' : ''}`} onClick={() => setBottomTab('analysis')}>
                Análisis del bot
              </button>
              <span style={{ marginLeft: 'auto', alignSelf: 'center', paddingRight: 12, fontSize: 11 }} className="muted mono">
                Patrimonio {fmtUsdt(eq)} · PnL no realizado {fmtUsdt(eq - account.balance)}
              </span>
            </div>
            <div className="panel-body">
              {bottomTab === 'positions' && (
                <PositionsPanel
                  account={account} marks={buildMarkets(market)} metaFor={metaFor}
                  onClose={handleClosePosition}
                  onSaveTpSl={(sym, tp, sl) => updateAccountState(setPositionTpSl(accountRef.current, sym, tp, sl).state)}
                  onLeverage={(sym, lev) => {
                    const res = updateLeverage(accountRef.current, sym, lev, buildMarkets(marketRef.current));
                    if (res.error) pushToast({ type: 'error', title: 'Apalancamiento', body: res.error });
                    else updateAccountState(res.state);
                  }}
                />
              )}
              {bottomTab === 'orders' && (
                <OpenOrdersPanel
                  account={account} metaFor={metaFor}
                  onCancel={(id) => updateAccountState(cancelOrder(accountRef.current, id))}
                  onCancelAll={() => updateAccountState(cancelAllOrders(accountRef.current))}
                />
              )}
              {bottomTab === 'history' && <HistoryPanel account={account} metaFor={metaFor} />}
              {bottomTab === 'analysis' && (
                <AnalysisPanel botResult={botResult} candles={candles} botConfig={botConfig} />
              )}
            </div>
          </section>
        </div>

        <div className="col book-col">
          <OrderBook
            depth={market.depth} meta={meta} lastPrice={market.last || market.mark}
            onPickPrice={(price) => {
              setForm((f) => ({ ...f, type: 'LIMIT', price: String(price) }));
              setFormError('');
              setRightTab('order');
            }}
          />
          <RecentTrades trades={market.trades} meta={meta} />
        </div>

        <div className="col">
          <section className="panel" style={{ flex: 1 }}>
            <div
              className="bot-signal-strip"
              style={{
                padding: '6px 12px', borderBottom: '1px solid #2b3139', display: 'flex',
                alignItems: 'center', gap: 8, cursor: 'pointer', background: 'rgba(240,185,11,.04)',
              }}
              onClick={() => setRightTab(rightTab === 'bot' ? 'order' : 'bot')}
              title="Pulsa para abrir el panel del bot"
            >
              <span className={`bot-signal-dot ${signal}`} />
              <span style={{ fontSize: 11, fontWeight: 700 }} className={signal === 'LONG' ? 'up' : signal === 'SHORT' ? 'down' : 'muted'}>
                Bot: {signal === 'LONG' ? 'LARGO' : signal === 'SHORT' ? 'CORTO' : 'ESPERA'}
              </span>
              <span className="muted" style={{ fontSize: 10, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>
                {botResult?.reason || 'EMA + RSI · clic para configurar'}
              </span>
              <span className="gold" style={{ fontSize: 10 }}>{rightTab === 'bot' ? '▴' : '▾'}</span>
            </div>
            <div className="right-tabs">
              <button className={`right-tab ${rightTab === 'order' ? 'active' : ''}`} onClick={() => setRightTab('order')}>
                Orden manual
              </button>
              <button className={`right-tab ${rightTab === 'bot' ? 'active' : ''}`} onClick={() => setRightTab('bot')}>
                Bot autocompletado
              </button>
            </div>
            <div className="panel-body">
              {rightTab === 'order' ? (
                <OrderForm
                  symbol={symbol} meta={meta} form={form} onChange={setForm}
                  onSubmit={submitOrder} available={available} markPrice={market.mark}
                  bestBid={market.bestBid} bestAsk={market.bestAsk}
                  autofilled={autofilled} position={position} error={formError}
                />
              ) : (
                <BotPanel
                  botConfig={botConfig} onChangeConfig={setBotConfig}
                  botResult={botResult} onAnalyze={handleAnalyze}
                  onAutofill={() => autofillForm(botResult?.draft)}
                  autoFill={autoFill} onToggleAutoFill={setAutoFill}
                  logs={botLogs} symbol={symbol} interval={interval}
                  available={available} meta={meta} busy={botBusy}
                />
              )}
            </div>
          </section>
        </div>
      </main>

      <footer className="footer-disclaimer">
        Aplicación independiente de simulación · No afiliada a ningún exchange ni proveedor de mercado ·
        Los precios son reales, el saldo y las órdenes son ficticios y nunca se envían a ningún mercado
      </footer>

      {resetOpen && <ResetAccountModal onClose={() => setResetOpen(false)} onConfirm={handleReset} />}

      <div className="toasts">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.type || ''}`}>
            <strong>{t.title}</strong>
            {t.body}
          </div>
        ))}
      </div>
    </div>
  );
}
