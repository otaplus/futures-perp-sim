import { fmt, fmtPrice, fmtCompact, fmtPct } from '../lib/format.js';

export default function MarketStrip({ symbol, market, meta }) {
  const p = meta?.pricePrecision ?? 2;
  const t = market.ticker || {};
  const pr = market.premium || {};
  const change = Number(t.priceChangePercent || 0);
  const mark = Number(market.mark || t.lastPrice || 0);

  return (
    <div className="market-strip">
      <div className="mark-price">
        <span className={change >= 0 ? 'up' : 'down'}>{fmtPrice(mark, p)}</span>
        <small>{symbol.replace('USDT', '/USDT')}</small>
      </div>
      <div className="stat">
        <label>Cambio 24h</label>
        <span className={change >= 0 ? 'up' : 'down'}>{fmtPct(change)}</span>
      </div>
      <div className="stat">
        <label>Máximo 24h</label>
        <span>{fmtPrice(t.highPrice, p)}</span>
      </div>
      <div className="stat">
        <label>Mínimo 24h</label>
        <span>{fmtPrice(t.lowPrice, p)}</span>
      </div>
      <div className="stat">
        <label>Volumen 24h (USDT)</label>
        <span>{fmtCompact(t.quoteVolume)}</span>
      </div>
      <div className="stat">
        <label>Precio Mark</label>
        <span>{fmtPrice(pr.markPrice, p)}</span>
      </div>
      <div className="stat">
        <label>Funding / 8h</label>
        <span className={Number(pr.lastFundingRate) >= 0 ? 'up' : 'down'}>
          {pr.lastFundingRate != null ? fmt(Number(pr.lastFundingRate) * 100, 4) + '%' : '--'}
        </span>
      </div>
    </div>
  );
}
