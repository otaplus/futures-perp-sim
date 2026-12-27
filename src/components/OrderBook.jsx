import { useMemo } from 'react';
import { fmtPrice, fmtQty } from '../lib/format.js';

export default function OrderBook({ depth, meta, lastPrice, onPickPrice }) {
  const p = meta?.pricePrecision ?? 2;
  const q = meta?.quantityPrecision ?? 3;
  const bids = (depth?.bids || []).slice(0, 11).map(([price, qty]) => [Number(price), Number(qty)]);
  const asks = (depth?.asks || []).slice(0, 11).map(([price, qty]) => [Number(price), Number(qty)]);

  const { bidRows, askRows, maxTotal } = useMemo(() => {
    let bSum = 0;
    const b = bids.map(([price, qty]) => {
      bSum += qty;
      return { price, qty, total: bSum };
    });
    let aSum = 0;
    const a = asks.map(([price, qty]) => {
      aSum += qty;
      return { price, qty, total: aSum };
    });
    return { bidRows: b, askRows: a, maxTotal: Math.max(bSum, aSum, 1) };
  }, [depth]);

  const spread = asks.length && bids.length ? asks[0][0] - bids[0][0] : 0;

  return (
    <section className="panel">
      <div className="panel-head">
        <div className="panel-title">Libro de órdenes</div>
        <span className="muted" style={{ fontSize: 10 }}>Clic = precio límite</span>
      </div>
      <div className="mini-head">
        <span>Precio (USDT)</span><span>Cantidad ({meta?.baseAsset || ''})</span><span>Total</span>
      </div>
      <table className="depth-table">
        <tbody>
          {askRows.slice().reverse().map((r, idx) => (
            <tr key={`a-${idx}`} onClick={() => onPickPrice(r.price)}>
              <td className="down">
                <span className="depth-bar ask" style={{ width: `${(r.total / maxTotal) * 100}%` }} />
                {fmtPrice(r.price, p)}
              </td>
              <td>{fmtQty(r.qty, q)}</td>
              <td className="muted">{fmtQty(r.total, q)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="depth-spread">
        <span className={lastPrice ? 'up' : ''}>{lastPrice ? fmtPrice(lastPrice, p) : '--'}</span>
        <span className="muted" style={{ fontSize: 10 }}>Spread {spread ? fmtPrice(spread, p) : '--'}</span>
      </div>
      <table className="depth-table">
        <tbody>
          {bidRows.map((r, idx) => (
            <tr key={`b-${idx}`} onClick={() => onPickPrice(r.price)}>
              <td className="up">
                <span className="depth-bar bid" style={{ width: `${(r.total / maxTotal) * 100}%` }} />
                {fmtPrice(r.price, p)}
              </td>
              <td>{fmtQty(r.qty, q)}</td>
              <td className="muted">{fmtQty(r.total, q)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
