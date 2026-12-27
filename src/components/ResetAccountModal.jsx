import { useEffect, useRef, useState } from 'react';
import { INITIAL_BALANCE } from '../lib/engine.js';
import { fmtUsdt } from '../lib/format.js';

const MAX_BALANCE = 1_000_000_000;
const PRESETS = [1000, 25000, 100000];

export default function ResetAccountModal({ onClose, onConfirm }) {
  const [mode, setMode] = useState('default');
  const [custom, setCustom] = useState('');
  const [error, setError] = useState('');
  const inputRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (mode === 'custom') inputRef.current?.focus();
  }, [mode]);

  const confirm = () => {
    let amount;
    if (mode === 'default') {
      amount = INITIAL_BALANCE;
    } else {
      amount = Number(String(custom).replace(',', '.').trim());
      if (!Number.isFinite(amount) || amount <= 0) {
        setError('Introduce un monto mayor que 0 USDT.');
        return;
      }
      if (amount > MAX_BALANCE) {
        setError(`El monto máximo es ${fmtUsdt(MAX_BALANCE)}.`);
        return;
      }
      amount = Math.round(amount * 100) / 100;
    }
    onConfirm(amount);
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="reset-title">
        <div className="modal-head">
          <h3 id="reset-title">Reiniciar cuenta</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        <div className="modal-body">
          <p className="modal-desc">
            Se borrarán las posiciones, órdenes abiertas y el historial, y se establecerá un nuevo saldo simulado.
          </p>

          <label className={`reset-option ${mode === 'default' ? 'selected' : ''}`}>
            <input
              type="radio" name="reset-mode" checked={mode === 'default'}
              onChange={() => { setMode('default'); setError(''); }}
            />
            <span className="reset-option-text">
              <b>Monto predeterminado</b>
              <small>Saldo inicial de {fmtUsdt(INITIAL_BALANCE)}</small>
            </span>
            <span className="reset-amount mono">{fmtUsdt(INITIAL_BALANCE)}</span>
          </label>

          <label className={`reset-option ${mode === 'custom' ? 'selected' : ''}`}>
            <input
              type="radio" name="reset-mode" checked={mode === 'custom'}
              onChange={() => { setMode('custom'); setError(''); }}
            />
            <span className="reset-option-text">
              <b>Monto personalizado</b>
              <small>Elige tu propio saldo inicial</small>
            </span>
          </label>

          {mode === 'custom' && (
            <div className="reset-custom">
              <div className="input-wrap">
                <input
                  ref={inputRef}
                  type="number" min="0.01" max={MAX_BALANCE} step="any"
                  placeholder="Ej. 5000"
                  value={custom}
                  onChange={(e) => { setCustom(e.target.value); setError(''); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') confirm(); }}
                />
                <span className="unit">USDT</span>
              </div>
              <div className="reset-presets">
                {PRESETS.map((v) => (
                  <button key={v} type="button" className="preset-btn" onClick={() => { setCustom(String(v)); setError(''); }}>
                    {fmtUsdt(v)}
                  </button>
                ))}
              </div>
              {error && <div className="form-error">{error}</div>}
            </div>
          )}
        </div>
        <div className="modal-actions">
          <button className="btn" onClick={onClose}>Cancelar</button>
          <button className="btn btn-red" onClick={confirm}>Reiniciar cuenta</button>
        </div>
      </div>
    </div>
  );
}
