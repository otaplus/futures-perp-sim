import { useState } from 'react';
import { fmt, fmtPrice, fmtQty, fmtPct, fmtTime, fmtUsdt } from '../lib/format.js';
import { unrealizedPnl } from '../lib/engine.js';
import { ema, rsi } from '../lib/indicators.js';

const TYPE_LABEL = {
  MARKET: 'Mercado', LIMIT: 'Límite',
  STOP_MARKET: 'Stop Mercado', TAKE_PROFIT_MARKET: 'Take Profit Mercado',
};

export function PositionsPanel({ account, marks, metaFor, onClose, onSaveTpSl, onLeverage }) {
  const [editing, setEditing] = useState(null);
  const [tp, setTp] = useState('');
  const [sl, setSl] = useState('');
  const [lev, setLev] = useState('');
  const positions = Object.values(account.positions);

  if (!positions.length) {
    return <div className="empty-state">No tienes posiciones abiertas.<br />Envía una orden manual desde el panel derecho.</div>;
  }

  return (
    <table className="data">
      <thead>
        <tr>
          <th>Par</th><th>Lado / Apal.</th><th>Cantidad</th><th>Entrada</th><th>Mark</th>
          <th>Margen</th><th>Liq. precio</th><th>TP / SL</th><th>PnL no realizado</th><th>ROE</th><th></th>
        </tr>
      </thead>
      <tbody>
        {positions.map((pos) => {
          const meta = metaFor(pos.symbol);
          const p = meta?.pricePrecision ?? 2;
          const q = meta?.quantityPrecision ?? 3;
          const mark = marks[pos.symbol]?.mark ?? marks[pos.symbol]?.last ?? pos.entryPrice;
          const pnl = unrealizedPnl(pos, mark);
          const roe = (pnl / Math.max(pos.margin, 1e-9)) * 100;
          const isEditing = editing === pos.symbol;
          return (
            <tr key={pos.symbol}>
              <td><b>{pos.symbol}</b> <span className="muted">USD-M</span></td>
              <td>
                <span className={`side-tag ${pos.side === 'LONG' ? 'long' : 'short'}`}>{pos.side === 'LONG' ? 'LARGO' : 'CORTO'}</span>
                {' '}<span className="gold">{pos.leverage}x</span>
              </td>
              <td>{fmtQty(pos.qty, q)}</td>
              <td>{fmtPrice(pos.entryPrice, p)}</td>
              <td>{fmtPrice(mark, p)}</td>
              <td>{fmtUsdt(pos.margin)}</td>
              <td className="down">{fmtPrice(pos.liqPrice, p)}</td>
              <td style={{ fontSize: 10 }}>
                {isEditing ? (
                  <span style={{ display: 'inline-flex', gap: 3 }}>
                    <input type="number" step="any" placeholder="TP" value={tp} onChange={(e) => setTp(e.target.value)} style={{ width: 62, background: '#0b0e11', border: '1px solid #2b3139', borderRadius: 3, padding: 2 }} />
                    <input type="number" step="any" placeholder="SL" value={sl} onChange={(e) => setSl(e.target.value)} style={{ width: 62, background: '#0b0e11', border: '1px solid #2b3139', borderRadius: 3, padding: 2 }} />
                    <button className="btn btn-sm btn-gold" onClick={() => { onSaveTpSl(pos.symbol, Number(tp), Number(sl)); setEditing(null); }}>OK</button>
                  </span>
                ) : (
                  <span>
                    <span className="up">{pos.takeProfit ? fmtPrice(pos.takeProfit, p) : '--'}</span> /{' '}
                    <span className="down">{pos.stopLoss ? fmtPrice(pos.stopLoss, p) : '--'}</span>{' '}
                    <button className="btn btn-sm btn-ghost" onClick={() => { setEditing(pos.symbol); setTp(pos.takeProfit || ''); setSl(pos.stopLoss || ''); }}>✎</button>
                  </span>
                )}
              </td>
              <td className={pnl >= 0 ? 'up' : 'down'}>{fmtUsdt(pnl)}</td>
              <td className={roe >= 0 ? 'up' : 'down'}>{fmtPct(roe)}</td>
              <td>
                {isEditing && (
                  <input type="number" min="1" placeholder="Lev" value={lev} onChange={(e) => setLev(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { onLeverage(pos.symbol, Number(lev)); setLev(''); setEditing(null); } }}
                    style={{ width: 44, background: '#0b0e11', border: '1px solid #2b3139', borderRadius: 3, padding: 2, marginRight: 4 }} />
                )}
                <button className="btn btn-sm" onClick={() => onClose(pos.symbol)}>Cerrar</button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function OpenOrdersPanel({ account, metaFor, onCancel, onCancelAll }) {
  if (!account.openOrders.length) {
    return <div className="empty-state">No hay órdenes abiertas.</div>;
  }
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '6px 10px' }}>
        <button className="btn btn-sm" onClick={onCancelAll}>Cancelar todas</button>
      </div>
      <table className="data">
        <thead>
          <tr>
            <th>Hora</th><th>Par</th><th>Tipo</th><th>Lado</th><th>Precio / Activación</th>
            <th>Cantidad</th><th>Apal.</th><th>Reduce only</th><th></th>
          </tr>
        </thead>
        <tbody>
          {account.openOrders.map((o) => {
            const p = metaFor(o.symbol)?.pricePrecision ?? 2;
            const q = metaFor(o.symbol)?.quantityPrecision ?? 3;
            return (
              <tr key={o.id}>
                <td className="muted">{fmtTime(o.time)}</td>
                <td><b>{o.symbol}</b></td>
                <td>{TYPE_LABEL[o.type] || o.type}</td>
                <td className={`side-tag ${o.side === 'BUY' ? 'long' : 'short'}`}>{o.side === 'BUY' ? 'COMPRA' : 'VENTA'}</td>
                <td>{fmtPrice(o.price || o.stopPrice, p)}</td>
                <td>{fmtQty(o.qty, q)}</td>
                <td className="gold">{o.leverage}x</td>
                <td className="muted">{o.reduceOnly ? 'Sí' : 'No'}</td>
                <td><button className="btn btn-sm" onClick={() => onCancel(o.id)}>Cancelar</button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

export function HistoryPanel({ account, metaFor }) {
  if (!account.history.length) {
    return <div className="empty-state">Aún no hay ejecuciones ni operaciones cerradas.</div>;
  }
  return (
    <table className="data">
      <thead>
        <tr>
          <th>Hora</th><th>Par</th><th>Lado</th><th>Tipo</th><th>Cantidad</th>
          <th>Precio</th><th>Comisión</th><th>PnL realizado</th><th>Estado</th>
        </tr>
      </thead>
      <tbody>
        {account.history.slice(0, 100).map((h) => {
          const p = metaFor(h.symbol)?.pricePrecision ?? 2;
          const q = metaFor(h.symbol)?.quantityPrecision ?? 3;
          return (
            <tr key={h.id}>
              <td className="muted">{fmtTime(h.time)}</td>
              <td><b>{h.symbol}</b></td>
              <td className={`side-tag ${h.side === 'BUY' ? 'long' : 'short'}`}>{h.side === 'BUY' ? 'COMPRA' : 'VENTA'}</td>
              <td className="muted">{h.orderType || h.kind}</td>
              <td>{fmtQty(h.qty, q)}</td>
              <td>{fmtPrice(h.price, p)}</td>
              <td className="muted">{fmt(h.fee, 4)}</td>
              <td className={(h.realizedPnl || 0) >= 0 ? 'up' : 'down'}>{fmtUsdt(h.realizedPnl || 0)}</td>
              <td className={h.status === 'LIQUIDATED' ? 'down' : 'muted'}>{h.note || h.status}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function AnalysisPanel({ botResult, candles, botConfig }) {
  const m = botResult?.metrics;
  if (!candles.length) return <div className="empty-state">Cargando velas para el análisis...</div>;
  const closes = candles.map((c) => c.close);
  const f = ema(closes, botConfig.emaFast);
  const s = ema(closes, botConfig.emaSlow);
  const r = rsi(closes, botConfig.rsiPeriod);
  const start = Math.max(0, candles.length - 12);
  const rows = [];
  for (let i = candles.length - 1; i >= start; i--) rows.push(i);

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(240px, 1fr) 1.3fr', gap: 12, padding: 10 }}>
      <div>
        <div className="bot-section-title">Última evaluación · EMA + RSI</div>
        <div className="signal-card" style={{ marginTop: 8 }}>
          <div className={`signal-badge ${botResult?.signal || 'WAIT'}`} style={{ fontSize: 13, marginBottom: 6 }}>
            {botResult?.signal || 'WAIT'}
          </div>
          <div className="signal-reason" style={{ marginBottom: 4 }}>{botResult?.reason || 'Sin análisis todavía.'}</div>
          {m && <div className="muted mono" style={{ fontSize: 10 }}>
            EMA {botConfig.emaFast}: {fmt(m.emaFast, 2)} · EMA {botConfig.emaSlow}: {fmt(m.emaSlow, 2)} · RSI: {fmt(m.rsi, 1)} · ATR: {fmt(m.atr, 2)}
          </div>}
        </div>
      </div>
      <div>
        <div className="bot-section-title">Últimas velas reales</div>
        <table className="data" style={{ marginTop: 8 }}>
          <thead><tr><th>Hora</th><th>Apertura</th><th>Cierre</th><th>EMA r.</th><th>EMA l.</th><th>RSI</th></tr></thead>
          <tbody>
            {rows.map((i) => (
              <tr key={i}>
                <td className="muted">{new Date(candles[i].time).toLocaleTimeString('es-ES', { hour12: false })}</td>
                <td>{fmt(candles[i].open, 2)}</td>
                <td className={candles[i].close >= candles[i].open ? 'up' : 'down'}>{fmt(candles[i].close, 2)}</td>
                <td className="gold">{f[i] != null ? fmt(f[i], 2) : '--'}</td>
                <td style={{ color: '#a78bfa' }}>{s[i] != null ? fmt(s[i], 2) : '--'}</td>
                <td>{r[i] != null ? fmt(r[i], 1) : '--'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
