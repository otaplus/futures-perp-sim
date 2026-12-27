import { fmt, fmtPrice } from '../lib/format.js';

export default function BotPanel({
  botConfig, onChangeConfig, botResult, onAnalyze, onAutofill, autoFill,
  onToggleAutoFill, logs, symbol, interval, available, meta, busy,
}) {
  const p = meta?.pricePrecision ?? 2;
  const set = (key, value) => onChangeConfig({ ...botConfig, [key]: value });
  const num = (key) => ({
    type: 'number', step: 'any', value: botConfig[key],
    onChange: (e) => set(key, e.target.value === '' ? '' : Number(e.target.value)),
    style: { width: '100%', height: 28, background: '#0b0e11', border: '1px solid #2b3139', borderRadius: 4, padding: '0 7px', fontFamily: 'var(--mono)' },
  });
  const m = botResult?.metrics;
  const signal = botResult?.signal || 'WAIT';

  return (
    <div className="bot-panel">
      <div className="bot-banner">
        <b>Modo solo autocompletado</b> · El bot analiza el mercado real, calcula lado, cantidad, apalancamiento y TP/SL, y rellena el formulario. <b>Nunca envía órdenes por ti.</b>
      </div>

      <div className="signal-card">
        <div className="signal-head">
          <span className={`signal-badge ${signal}`}>
            {signal === 'LONG' ? '▲ SEÑAL LARGO' : signal === 'SHORT' ? '▼ SEÑAL CORTO' : '● ESPERAR'}
          </span>
          <span className="muted">{symbol} · {interval}</span>
        </div>
        <div className="signal-reason">{botResult?.reason || 'Pulsa «Analizar y rellenar» para evaluar las velas actuales.'}</div>
        {m && (
          <>
            <div className="metric-grid">
              <div className="metric"><label>EMA rápida ({botConfig.emaFast})</label><b className="gold">{fmtPrice(m.emaFast, p)}</b></div>
              <div className="metric"><label>EMA lenta ({botConfig.emaSlow})</label><b style={{ color: '#a78bfa' }}>{fmtPrice(m.emaSlow, p)}</b></div>
              <div className="metric"><label>RSI ({botConfig.rsiPeriod})</label><b className={m.rsi > botConfig.rsiOverbought ? 'down' : m.rsi < botConfig.rsiOversold ? 'up' : ''}>{fmt(m.rsi, 1)}</b></div>
              <div className="metric"><label>ATR (14)</label><b>{fmtPrice(m.atr, p)}</b></div>
            </div>
            <div className="rsi-bar"><span className="rsi-marker" style={{ left: `${Math.min(100, Math.max(0, m.rsi))}%` }} /></div>
          </>
        )}
        {botResult?.notes?.length > 0 && (
          <div style={{ marginTop: 8, fontSize: 10, color: 'var(--muted)', lineHeight: 1.5 }}>
            {botResult.notes.map((n, i) => <div key={i}>• {n}</div>)}
          </div>
        )}
      </div>

      <div className="bot-actions">
        <button className="btn btn-gold" disabled={busy} onClick={() => onAnalyze(true)}>
          {busy ? 'Analizando...' : 'Analizar y rellenar formulario'}
        </button>
        <div className="bot-grid">
          <button className="btn btn-sm" disabled={busy} onClick={() => onAnalyze(false)}>Solo analizar</button>
          <button className="btn btn-sm" disabled={!botResult?.draft} onClick={onAutofill}>Rellenar de nuevo</button>
        </div>
        <label className="check-row" style={{ marginTop: 2 }}>
          <input type="checkbox" checked={autoFill} onChange={(e) => onToggleAutoFill(e.target.checked)} />
          Auto-rellenar cuando aparezca una nueva señal (sin enviar)
        </label>
      </div>

      <div className="bot-section-title">Parámetros de la estrategia</div>
      <div className="bot-grid">
        <div className="field"><label>EMA rápida</label><input {...num('emaFast')} /></div>
        <div className="field"><label>EMA lenta</label><input {...num('emaSlow')} /></div>
        <div className="field"><label>Período RSI</label><input {...num('rsiPeriod')} /></div>
        <div className="field"><label>RSI sobrecompra</label><input {...num('rsiOverbought')} /></div>
        <div className="field"><label>RSI sobreventa</label><input {...num('rsiOversold')} /></div>
        <div className="field">
          <label>Modo de señal</label>
          <div className="select-wrap" style={{ height: 28 }}>
            <select value={botConfig.signalMode || 'TREND'} onChange={(e) => set('signalMode', e.target.value)}>
              <option value="TREND">Tendencia + RSI</option>
              <option value="CROSS">Solo cruces EMA</option>
            </select>
          </div>
        </div>
        <div className="field"><label>Riesgo por operación (%)</label><input {...num('riskPct')} /></div>
        <div className="field"><label>Apalancamiento (x)</label><input {...num('leverage')} /></div>
        <div className="field">
          <label>Tipo de orden</label>
          <div className="select-wrap" style={{ height: 28 }}>
            <select value={botConfig.orderType} onChange={(e) => set('orderType', e.target.value)}>
              <option value="MARKET">Mercado</option>
              <option value="LIMIT">Límite (retroceso)</option>
            </select>
          </div>
        </div>
        {botConfig.orderType === 'LIMIT' && (
          <div className="field"><label>Offset límite (%)</label><input {...num('limitOffsetPct')} /></div>
        )}
        <div className="field"><label>TP (× ATR)</label><input {...num('tpAtr')} /></div>
        <div className="field"><label>SL (× ATR)</label><input {...num('slAtr')} /></div>
      </div>
      <label className="check-row">
        <input type="checkbox" checked={Boolean(botConfig.useTpSl)} onChange={(e) => set('useTpSl', e.target.checked)} />
        Incluir Take Profit y Stop Loss calculados con ATR
      </label>
      <div className="muted" style={{ fontSize: 10 }}>
        Disponible para calcular tamaño: <b className="mono">{fmt(available, 2)} USDT</b>
      </div>

      <div className="bot-section-title">Registro de señales</div>
      <div className="bot-log">
        {logs.length ? logs.map((l, i) => (
          <div key={i}>
            <span className="muted">{l.time}</span> · <b className={l.signal === 'LONG' ? 'up' : l.signal === 'SHORT' ? 'down' : 'muted'}>{l.signal}</b> · {l.text}
          </div>
        )) : <div className="muted">Sin análisis registrados todavía.</div>}
      </div>
    </div>
  );
}
