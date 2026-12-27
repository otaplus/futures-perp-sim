import { useMemo, useState, useEffect, useRef } from 'react';
import { fmtUsdt } from '../lib/format.js';
import { equity } from '../lib/engine.js';

const QUICK = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'DOGEUSDT'];

export default function TopBar({ exchangeInfo, symbol, onSymbolChange, connection, account, marks, onReset }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const menuRef = useRef(null);

  useEffect(() => {
    const onClick = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const symbols = useMemo(() => {
    const all = (exchangeInfo?.symbols || []).filter(
      (s) => s.quoteAsset === 'USDT' && s.status === 'TRADING' && s.contractType === 'PERPETUAL',
    );
    const q = query.trim().toUpperCase();
    if (!q) {
      const quick = QUICK.map((name) => all.find((s) => s.symbol === name)).filter(Boolean);
      return [...quick, ...all.filter((s) => !QUICK.includes(s.symbol))].slice(0, 40);
    }
    return all.filter((s) => s.symbol.includes(q) || s.baseAsset.includes(q)).slice(0, 40);
  }, [exchangeInfo, query]);

  const meta = (exchangeInfo?.symbols || []).find((s) => s.symbol === symbol);
  const eq = equity(account, marks);
  const connLabel = connection.ws === 'connected'
    ? 'Tiempo real'
    : connection.error ? 'Error de conexión' : 'Mercado (REST)';

  return (
    <header className="topbar">
      <div className="brand">
        <div className="brand-logo" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none">
            <path d="M5 3v14M5 6v8" stroke="#181a20" strokeWidth="1.8" strokeLinecap="round" />
            <rect x="3.5" y="8" width="3" height="5" rx=".6" fill="#181a20" />
            <path d="M14 3v14M14 5v9" stroke="#181a20" strokeWidth="1.8" strokeLinecap="round" />
            <rect x="12.5" y="6" width="3" height="7" rx=".6" fill="#181a20" />
          </svg>
        </div>
        <span>FUTURES SIM</span>
        <span className="brand-sub">MERCADO REAL · DINERO SIMULADO</span>
      </div>
      <div className="topbar-divider" />

      <div className="symbol-picker" ref={menuRef}>
        <button className="symbol-btn" onClick={() => setOpen((v) => !v)}>
          {meta ? `${meta.baseAsset}/${meta.quoteAsset}` : symbol}
          <small>PERPETUO</small>
          <span className="muted">▾</span>
        </button>
        {open && (
          <div className="symbol-menu">
            <input
              className="symbol-search"
              placeholder="Buscar par (BTC, ETH, SOL...)"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoFocus
            />
            <div style={{ maxHeight: 320, overflow: 'auto' }}>
              {symbols.map((s) => (
                <button
                  key={s.symbol}
                  className={`symbol-row ${s.symbol === symbol ? 'active' : ''}`}
                  onClick={() => { onSymbolChange(s.symbol); setOpen(false); setQuery(''); }}
                >
                  <b>{s.baseAsset}<span>/{s.quoteAsset}</span></b>
                  <span>{s.symbol}</span>
                </button>
              ))}
              {!symbols.length && <div className="empty-state">Sin resultados</div>}
            </div>
          </div>
        )}
      </div>

      <div className="status-pill" title={connection.error || 'Datos públicos de mercado'}>
        <span className={`dot ${connection.error ? 'err' : connection.ws === 'connected' ? 'live' : 'warn'}`} />
        {connLabel}
      </div>

      <div className="topbar-right">
        <div className="wallet-mini">
          <small>Patrimonio simulado</small>
          <b className={eq >= account.balance ? 'up' : 'down'}>{fmtUsdt(eq)}</b>
        </div>
        <div className="wallet-mini">
          <small>Saldo disponible</small>
          <b>{fmtUsdt(account.balance)}</b>
        </div>
        <button className="btn btn-sm" onClick={onReset} title="Reiniciar saldo (predeterminado o personalizado) y borrar operaciones">
          Reiniciar cuenta
        </button>
      </div>
    </header>
  );
}
