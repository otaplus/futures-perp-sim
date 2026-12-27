import { fmtPrice, fmtQty, fmtTime } from '../lib/format.js';

export default function RecentTrades({ trades, meta }) {
  const p = meta?.pricePrecision ?? 2;
  const q = meta?.quantityPrecision ?? 3;
  return (
    <section className="panel trades-col">
      <div className="panel-head">
        <div className="panel-title">Operaciones recientes</div>
      </div>
      <div className="mini-head">
        <span>Precio (USDT)</span><span>Cantidad</span><span>Hora</span>
      </div>
      <div className="panel-body">
        <table className="depth-table">
          <tbody>
            {trades.slice(0, 22).map((t) => (
              <tr key={t.id}>
                <td className={t.isBuyerMaker ? 'down' : 'up'}>{fmtPrice(t.price, p)}</td>
                <td>{fmtQty(t.qty, q)}</td>
                <td className="muted">{fmtTime(t.time)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!trades.length && <div className="empty-state">Esperando operaciones...</div>}
      </div>
    </section>
  );
}
