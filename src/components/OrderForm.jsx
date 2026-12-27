import { useEffect, useState } from 'react';
import { fmt, fmtPrice, fmtUsdt, roundToStep } from '../lib/format.js';

const TYPES = [
  { value: 'MARKET', label: 'Mercado' },
  { value: 'LIMIT', label: 'Límite' },
  { value: 'STOP_MARKET', label: 'Stop Mercado' },
  { value: 'TAKE_PROFIT_MARKET', label: 'Take Profit Mercado' },
];

function Field({ name, label, autofilled, children }) {
  const isLit = Boolean(autofilled?.[name]);
  return (
    <div className={`field ${isLit ? 'autofilled' : ''}`} key={`${name}-${isLit ? autofilled[name] : 0}`}>
      <label>
        <span>{label}</span>
        {isLit && <span className="bot-tag">AUTO · BOT</span>}
      </label>
      {children}
    </div>
  );
}

export default function OrderForm({
  symbol, meta, form, onChange, onSubmit, available, markPrice, bestBid, bestAsk,
  autofilled, position, error,
}) {
  const [showTpSl, setShowTpSl] = useState(true);
  useEffect(() => {
    if (autofilled?.takeProfit || autofilled?.stopLoss) setShowTpSl(true);
  }, [autofilled]);
  const pricePrecision = meta?.pricePrecision ?? 2;
  const qtyPrecision = meta?.quantityPrecision ?? 3;
  const step = meta?.stepSize || 0.001;
  const tick = meta?.tickSize || 0.01;
  const maxLev = Math.min(meta?.maxLeverage || 20, 125);
  const refPrice = Number(form.price) || Number(form.stopPrice) || markPrice || bestAsk || 0;
  const qty = Number(form.qty) || 0;
  const notional = qty * refPrice;
  const margin = notional / Math.max(1, Number(form.leverage) || 1);
  const fee = notional * (form.type === 'LIMIT' ? 0.0002 : 0.0005);
  const base = meta?.baseAsset || symbol.replace('USDT', '');

  const set = (patch) => onChange({ ...form, ...patch });

  const applyPct = (pct) => {
    if (!refPrice) return;
    const raw = (Math.max(0, available) * (pct / 100) * Number(form.leverage)) / refPrice;
    const rounded = roundToStep(raw, step);
    set({ qty: rounded > 0 ? rounded.toFixed(Math.max(qtyPrecision, 8)) : '' });
  };

  return (
    <form className="order-form" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
      <div className="margin-row">
        <span>Cross · Margen USDT</span>
        <span className="leverage-badge" title="Apalancamiento del formulario">{form.leverage}x</span>
      </div>
      <Field name="leverage" label={`Apalancamiento (máx. ${maxLev}x)`} autofilled={autofilled}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <input
            type="range" min="1" max={maxLev} value={Math.min(Number(form.leverage) || 1, maxLev)}
            onChange={(e) => set({ leverage: Number(e.target.value) })}
            style={{ flex: 1, accentColor: '#f0b90b' }}
          />
          <input
            className="mono" type="number" min="1" max={maxLev}
            value={form.leverage}
            onChange={(e) => set({ leverage: Math.max(1, Math.min(maxLev, Number(e.target.value) || 1)) })}
            style={{
              width: 54, height: 30, background: '#0b0e11', border: '1px solid #2b3139',
              borderRadius: 4, padding: '0 6px', textAlign: 'right',
            }}
          />
        </div>
      </Field>

      <Field name="side" label="Dirección" autofilled={autofilled}>
        <div className="side-switch">
          <button
            type="button" className={`side-btn buy ${form.side === 'BUY' ? 'active' : ''}`}
            onClick={() => set({ side: 'BUY' })}
          >Comprar / Largo</button>
          <button
            type="button" className={`side-btn sell ${form.side === 'SELL' ? 'active' : ''}`}
            onClick={() => set({ side: 'SELL' })}
          >Vender / Corto</button>
        </div>
      </Field>

      <Field name="type" label="Tipo de orden" autofilled={autofilled}>
        <div className="select-wrap">
          <select value={form.type} onChange={(e) => set({ type: e.target.value, price: '', stopPrice: '' })}>
            {TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </div>
      </Field>

      {form.type === 'LIMIT' && (
        <Field name="price" label="Precio límite" autofilled={autofilled}>
          <div className="input-wrap">
            <input
              type="number" step={tick} placeholder={fmtPrice(markPrice, pricePrecision)}
              value={form.price} onChange={(e) => set({ price: e.target.value })}
            />
            <span className="unit">USDT</span>
          </div>
        </Field>
      )}

      {(form.type === 'STOP_MARKET' || form.type === 'TAKE_PROFIT_MARKET') && (
        <Field name="stopPrice" label="Precio de activación" autofilled={autofilled}>
          <div className="input-wrap">
            <input
              type="number" step={tick} placeholder={fmtPrice(markPrice, pricePrecision)}
              value={form.stopPrice} onChange={(e) => set({ stopPrice: e.target.value })}
            />
            <span className="unit">USDT</span>
          </div>
        </Field>
      )}

      <Field name="reduceOnly" label="" autofilled={autofilled}>
        <label className="check-row">
          <input type="checkbox" checked={form.reduceOnly} onChange={(e) => set({ reduceOnly: e.target.checked })} />
          Solo reducción (no abreposición contraria)
        </label>
      </Field>

      <Field name="qty" label={`Cantidad (${base})`} autofilled={autofilled}>
        <div className="input-wrap">
          <input
            type="number" step={step} min="0" placeholder="0.00"
            value={form.qty} onChange={(e) => set({ qty: e.target.value })}
          />
          <span className="unit">{base}</span>
        </div>
      </Field>
      <div className="pct-row">
        {[25, 50, 75, 100].map((pct) => (
          <button type="button" key={pct} className="pct-btn" onClick={() => applyPct(pct)}>{pct}%</button>
        ))}
      </div>

      <div className="check-row" style={{ justifyContent: 'space-between' }}>
        <label className="check-row">
          <input type="checkbox" checked={showTpSl} onChange={(e) => setShowTpSl(e.target.checked)} />
          Take Profit / Stop Loss
        </label>
        {position && <span className="muted">Posición: {position.side} {position.qty}</span>}
      </div>

      {showTpSl && (
        <div className="bot-grid">
          <Field name="takeProfit" label="TP (al cerrar)" autofilled={autofilled}>
            <div className="input-wrap">
              <input type="number" step={tick} placeholder="--" value={form.takeProfit || ''}
                onChange={(e) => set({ takeProfit: e.target.value })} />
            </div>
          </Field>
          <Field name="stopLoss" label="SL (al cerrar)" autofilled={autofilled}>
            <div className="input-wrap">
              <input type="number" step={tick} placeholder="--" value={form.stopLoss || ''}
                onChange={(e) => set({ stopLoss: e.target.value })} />
            </div>
          </Field>
        </div>
      )}

      <div className="order-summary mono">
        <div><span className="muted">Disponible</span><span>{fmtUsdt(available)}</span></div>
        <div><span className="muted">Margen requerido</span><span>{fmtUsdt(margin)}</span></div>
        <div><span className="muted">Valor nominal</span><span>{fmtUsdt(notional)}</span></div>
        <div><span className="muted">Comisión estimada</span><span>{fmt(fee, 4)} USDT</span></div>
        <div><span className="muted">Precio referencia</span><span>{fmtPrice(refPrice, pricePrecision)}</span></div>
      </div>

      {error && <div className="form-error">{error}</div>}

      <button
        type="submit"
        className={`submit-order ${form.side === 'BUY' ? 'buy' : 'sell'}`}
        title="Ejecución manual: el bot nunca envía esta orden"
      >
        {form.side === 'BUY' ? 'Comprar / Largo' : 'Vender / Corto'} {symbol.replace('USDT', '')}
      </button>
      <div className="form-note">
        Ejecución simulada contra precios reales de mercado. El bot solo rellena los campos; la confirmación es tuya.
      </div>
    </form>
  );
}
