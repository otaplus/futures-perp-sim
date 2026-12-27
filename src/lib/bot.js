import { ema, rsi, atr } from './indicators.js';
import { roundToStep } from './format.js';

export const DEFAULT_BOT_CONFIG = {
  emaFast: 12,
  emaSlow: 26,
  rsiPeriod: 14,
  rsiOverbought: 70,
  rsiOversold: 30,
  riskPct: 2,
  leverage: 10,
  tpAtr: 2.2,
  slAtr: 1.2,
  orderType: 'MARKET',
  limitOffsetPct: 0.15,
  useTpSl: true,
  signalMode: 'TREND',
};

/**
 * Estrategia EMA crossover + RSI sobre velas reales de mercado.
 * IMPORTANTE: solo calcula y propone un borrador de orden; nunca ejecuta nada.
 */
export function analyzeMarket(candles, config, context = {}) {
  const cfg = { ...DEFAULT_BOT_CONFIG, ...config };
  const minBars = Math.max(cfg.emaSlow, cfg.rsiPeriod, cfg.tpAtr ? 20 : 20) + 5;
  if (!candles || candles.length < minBars) {
    return {
      signal: 'WAIT',
      draft: null,
      reason: `Se necesitan al menos ${minBars} velas para evaluar la estrategia (hay ${candles?.length || 0}).`,
      metrics: null,
    };
  }

  const closes = candles.map((c) => c.close);
  const fast = ema(closes, cfg.emaFast);
  const slow = ema(closes, cfg.emaSlow);
  const rsiValues = rsi(closes, cfg.rsiPeriod);
  const atrValues = atr(candles, 14);

  const i = closes.length - 1;
  const lastFast = fast[i];
  const lastSlow = slow[i];
  const prevFast = fast[i - 1];
  const prevSlow = slow[i - 1];
  const lastRsi = rsiValues[i];
  const lastAtr = atrValues[i] || lastSlow * 0.005;
  const price = closes[i];

  // Buscar cruce en las últimas 4 velas
  let cross = null;
  let crossAge = null;
  for (let offset = 0; offset <= 3; offset++) {
    const k = i - offset;
    if (k < 1 || fast[k - 1] == null || slow[k - 1] == null) break;
    if (fast[k - 1] <= slow[k - 1] && fast[k] > slow[k]) {
      cross = 'GOLDEN';
      crossAge = offset;
      break;
    }
    if (fast[k - 1] >= slow[k - 1] && fast[k] < slow[k]) {
      cross = 'DEATH';
      crossAge = offset;
      break;
    }
  }

  const trendUp = lastFast > lastSlow;
  let signal = 'WAIT';
  let reason = '';
  const notes = [];

  if (cross === 'GOLDEN' && lastRsi < cfg.rsiOverbought && lastRsi > 35) {
    signal = 'LONG';
    reason = `Cruce alcista EMA${cfg.emaFast}/EMA${cfg.emaSlow}${crossAge ? ` hace ${crossAge} velas` : ''} con RSI ${lastRsi.toFixed(1)} (sin sobrecompra).`;
  } else if (cross === 'DEATH' && lastRsi > cfg.rsiOversold && lastRsi < 65) {
    signal = 'SHORT';
    reason = `Cruce bajista EMA${cfg.emaFast}/EMA${cfg.emaSlow}${crossAge ? ` hace ${crossAge} velas` : ''} con RSI ${lastRsi.toFixed(1)} (sin sobreventa).`;
  } else if (lastRsi >= cfg.rsiOverbought) {
    reason = `RSI ${lastRsi.toFixed(1)} en sobrecompra (≥ ${cfg.rsiOverbought}): se evita abrir largos.`;
  } else if (lastRsi <= cfg.rsiOversold) {
    reason = `RSI ${lastRsi.toFixed(1)} en sobreventa (≤ ${cfg.rsiOversold}): se evita abrir cortos.`;
  } else if (cross === 'GOLDEN') {
    reason = `Cruce alcista detectado pero RSI ${lastRsi.toFixed(1)} demasiado alto (≥ ${cfg.rsiOverbought}).`;
  } else if (cross === 'DEATH') {
    reason = `Cruce bajista detectado pero RSI ${lastRsi.toFixed(1)} demasiado bajo (≤ ${cfg.rsiOversold}).`;
  } else if (cfg.signalMode === 'TREND') {
    const extendedUp = price > lastFast * 1.004;
    const extendedDown = price < lastFast * 0.996;
    if (trendUp && lastRsi >= 40 && lastRsi <= cfg.rsiOverbought && !extendedUp) {
      signal = 'LONG';
      reason = `Tendencia alcista (EMA${cfg.emaFast} > EMA${cfg.emaSlow}) con RSI ${lastRsi.toFixed(1)} y precio sin extensión: entrada a favor de tendencia.`;
    } else if (!trendUp && lastRsi <= 60 && lastRsi >= cfg.rsiOversold && !extendedDown) {
      signal = 'SHORT';
      reason = `Tendencia bajista (EMA${cfg.emaFast} < EMA${cfg.emaSlow}) con RSI ${lastRsi.toFixed(1)} y precio sin extensión: entrada a favor de tendencia.`;
    } else {
      reason = `Tendencia ${trendUp ? 'alcista' : 'bajista'} pero precio extendido respecto a EMA${cfg.emaFast} (RSI ${lastRsi.toFixed(1)}): esperar retroceso.`;
    }
  } else {
    reason = `Sin cruce reciente de EMAs (tendencia ${trendUp ? 'alcista' : 'bajista'}, RSI ${lastRsi.toFixed(1)}): esperar.`;
  }

  const metrics = {
    price,
    emaFast: lastFast,
    emaSlow: lastSlow,
    rsi: lastRsi,
    atr: lastAtr,
    cross,
    crossAge,
    trend: trendUp ? 'ALCISTA' : 'BAJISTA',
  };

  const meta = context.meta || {};
  const tick = meta.tickSize || 0.01;
  const step = meta.stepSize || 0.001;
  const minQty = meta.minQty || step;
  const available = Math.max(0, Number(context.availableBalance ?? 10_000));

  if (signal === 'WAIT') {
    return { signal, draft: null, reason, metrics, notes };
  }

  const isLong = signal === 'LONG';
  const side = isLong ? 'BUY' : 'SELL';
  const leverage = Math.min(Math.max(1, Number(cfg.leverage) || 10), meta.maxLeverage || 125);
  const riskUsd = available * (cfg.riskPct / 100);
  const notional = riskUsd * leverage;
  let qty = roundToStep(notional / price, step);
  if (qty < minQty) qty = minQty;
  // No superar el margen disponible
  const maxQty = roundToStep((available * leverage * 0.95) / price, step);
  if (qty > maxQty) qty = maxQty;

  const tpDistance = lastAtr * cfg.tpAtr;
  const slDistance = lastAtr * cfg.slAtr;
  const takeProfit = cfg.useTpSl
    ? roundToStep(isLong ? price + tpDistance : price - tpDistance, tick)
    : null;
  const stopLoss = cfg.useTpSl
    ? roundToStep(isLong ? price - slDistance : price + slDistance, tick)
    : null;

  let limitPrice = null;
  if (cfg.orderType === 'LIMIT') {
    const offset = price * (cfg.limitOffsetPct / 100);
    limitPrice = roundToStep(isLong ? price - offset : price + offset, tick);
  }

  notes.push(`Riesgo: ${cfg.riskPct}% de ${available.toFixed(2)} USDT = ${riskUsd.toFixed(2)} USDT`);
  notes.push(`Apalancamiento ${leverage}x · Nominal ~${(qty * price).toFixed(2)} USDT`);
  if (cfg.useTpSl) notes.push(`TP ${cfg.tpAtr}×ATR · SL ${cfg.slAtr}×ATR (ATR ${lastAtr.toFixed(2)})`);

  return {
    signal,
    reason,
    notes,
    metrics,
    draft: {
      symbol: context.symbol,
      side,
      type: cfg.orderType || 'MARKET',
      qty,
      price: limitPrice,
      stopPrice: null,
      leverage,
      takeProfit,
      stopLoss,
      reduceOnly: false,
    },
  };
}
