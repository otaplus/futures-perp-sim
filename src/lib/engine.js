import { roundToStep } from './format.js';

export const INITIAL_BALANCE = 10_000;
export const FEE_MAKER = 0.0002;
export const FEE_TAKER = 0.0005;
export const MMR = 0.005; // maintenance margin rate simplificado

export function createInitialState(initialBalance = INITIAL_BALANCE) {
  return {
    version: 1,
    balance: initialBalance,
    positions: {},
    openOrders: [],
    history: [],
    createdAt: Date.now(),
  };
}

const clone = (s) => ({
  ...s,
  positions: { ...s.positions },
  openOrders: [...s.openOrders],
  history: [...s.history],
});

let seq = Date.now();
export function nextId(prefix = 'o') {
  seq += 1;
  return `${prefix}_${seq}`;
}

export function unrealizedPnl(pos, markPrice) {
  if (!pos || !markPrice) return 0;
  return (markPrice - pos.entryPrice) * pos.qty * (pos.side === 'LONG' ? 1 : -1);
}

export function calcLiqPrice(entryPrice, leverage, side, mmr = MMR) {
  const lev = Math.max(1, Number(leverage) || 1);
  if (side === 'LONG') return entryPrice * (1 - 1 / lev + mmr);
  return entryPrice * (1 + 1 / lev - mmr);
}

export function positionMargin(pos) {
  return (pos.qty * pos.entryPrice) / Math.max(1, pos.leverage);
}

export function usedMargin(state) {
  return Object.values(state.positions).reduce((sum, p) => sum + positionMargin(p), 0);
}

export function reservedMargin(state) {
  return state.openOrders.reduce((sum, o) => {
    const ref = o.price || o.stopPrice || 0;
    return sum + (o.qty * ref) / Math.max(1, o.leverage || 1);
  }, 0);
}

export function totalUnrealized(state, marks = {}) {
  return Object.values(state.positions).reduce(
    (sum, p) => sum + unrealizedPnl(p, marks[p.symbol]?.mark ?? marks[p.symbol]?.last ?? p.entryPrice),
    0,
  );
}

export function equity(state, marks = {}) {
  return state.balance + totalUnrealized(state, marks);
}

export function availableBalance(state, marks = {}) {
  return state.balance + totalUnrealized(state, marks) - usedMargin(state) - reservedMargin(state);
}

function addHistory(state, entry) {
  state.history.unshift({ id: nextId('h'), time: Date.now(), ...entry });
  if (state.history.length > 300) state.history.length = 300;
}

function setPosition(state, symbol, pos) {
  if (!pos || pos.qty <= 1e-9) delete state.positions[symbol];
  else state.positions[symbol] = pos;
}

function closePositionInternal(state, symbol, price, now, note, feeRate = FEE_TAKER) {
  const pos = state.positions[symbol];
  if (!pos) return { state, event: null };
  const fee = pos.qty * price * feeRate;
  const pnl = (price - pos.entryPrice) * pos.qty * (pos.side === 'LONG' ? 1 : -1);
  state.balance += pnl - fee;
  delete state.positions[symbol];
  addHistory(state, {
    symbol,
    side: pos.side === 'LONG' ? 'SELL' : 'BUY',
    qty: pos.qty,
    price,
    leverage: pos.leverage,
    fee,
    realizedPnl: pnl - fee,
    kind: 'CLOSE',
    status: note === 'LIQUIDACIÓN' ? 'LIQUIDATED' : 'FILLED',
    note,
    time: now || Date.now(),
  });
  return {
    state,
    event: { type: note === 'LIQUIDACIÓN' ? 'liquidation' : 'closed', symbol, pnl: pnl - fee, note },
  };
}

export function applyFill(input, order, price, isMaker = false, note = 'FILLED', now = Date.now()) {
  const state = clone(input);
  const feeRate = isMaker ? FEE_MAKER : FEE_TAKER;
  const fee = order.qty * price * feeRate;
  state.balance -= fee;
  const side = order.side === 'BUY' ? 'LONG' : 'SHORT';
  const pos = state.positions[order.symbol];

  if (!pos || pos.side === side) {
    const qty = (pos?.qty || 0) + order.qty;
    const entryPrice = pos
      ? (pos.entryPrice * pos.qty + price * order.qty) / qty
      : price;
    const leverage = Number(order.leverage || pos?.leverage || 10);
    const newPos = {
      symbol: order.symbol,
      side,
      qty,
      entryPrice,
      leverage,
      margin: (qty * entryPrice) / leverage,
      liqPrice: calcLiqPrice(entryPrice, leverage, side),
      takeProfit: order.takeProfit ?? pos?.takeProfit ?? null,
      stopLoss: order.stopLoss ?? pos?.stopLoss ?? null,
      createdAt: pos?.createdAt || now,
      updateTime: now,
    };
    setPosition(state, order.symbol, newPos);
    addHistory(state, {
      symbol: order.symbol,
      side: order.side,
      qty: order.qty,
      price,
      leverage,
      fee,
      realizedPnl: -fee,
      kind: pos ? 'INCREASE' : 'OPEN',
      status: note,
      orderType: order.type,
      note,
      time: now,
    });
    return { state, event: { type: 'open', symbol: order.symbol, side, qty: order.qty, price } };
  }

  // Orden en sentido contrario: cerrar/reducir primero
  const closeQty = Math.min(pos.qty, order.qty);
  const openQty = order.qty - closeQty;
  const pnl = (price - pos.entryPrice) * closeQty * (pos.side === 'LONG' ? 1 : -1);
  state.balance += pnl;
  const remaining = pos.qty - closeQty;
  if (remaining > 1e-9) {
    setPosition(state, order.symbol, {
      ...pos,
      qty: remaining,
      margin: (remaining * pos.entryPrice) / pos.leverage,
      updateTime: now,
    });
  } else {
    delete state.positions[order.symbol];
  }
  addHistory(state, {
    symbol: order.symbol,
    side: order.side,
    qty: closeQty,
    price,
    leverage: pos.leverage,
    fee,
    realizedPnl: pnl - fee,
    kind: 'CLOSE',
    status: note,
    orderType: order.type,
    note,
    time: now,
  });

  let event = { type: 'closed', symbol: order.symbol, pnl: pnl - fee, note };

  if (openQty > 1e-9 && !order.reduceOnly) {
    const leverage = Number(order.leverage || pos.leverage);
    setPosition(state, order.symbol, {
      symbol: order.symbol,
      side,
      qty: openQty,
      entryPrice: price,
      leverage,
      margin: (openQty * price) / leverage,
      liqPrice: calcLiqPrice(price, leverage, side),
      takeProfit: order.takeProfit ?? null,
      stopLoss: order.stopLoss ?? null,
      createdAt: now,
      updateTime: now,
    });
    addHistory(state, {
      symbol: order.symbol,
      side: order.side,
      qty: openQty,
      price,
      leverage,
      fee: 0,
      realizedPnl: 0,
      kind: 'OPEN',
      status: 'FILLED',
      orderType: order.type,
      note: 'FLIP',
      time: now,
    });
    event = { type: 'flip', symbol: order.symbol, side, qty: openQty, price };
  }
  return { state, event };
}

export function placeOrder(input, draft, market = {}, meta = {}) {
  const state = clone(input);
  const now = Date.now();
  const step = meta.stepSize || 0.001;
  const tick = meta.tickSize || 0.01;
  const minQty = meta.minQty || step;

  const order = {
    id: nextId('o'),
    symbol: draft.symbol,
    side: draft.side,
    type: draft.type || 'MARKET',
    qty: Number(roundToStep(Number(draft.qty), step).toFixed(Math.max(8, meta.quantityPrecision ?? 3))),
    price: draft.price ? roundToStep(Number(draft.price), tick) : null,
    stopPrice: draft.stopPrice ? roundToStep(Number(draft.stopPrice), tick) : null,
    takeProfit: draft.takeProfit ? roundToStep(Number(draft.takeProfit), tick) : null,
    stopLoss: draft.stopLoss ? roundToStep(Number(draft.stopLoss), tick) : null,
    leverage: Math.min(Math.max(1, Number(draft.leverage) || 10), meta.maxLeverage || 125),
    reduceOnly: Boolean(draft.reduceOnly),
    time: now,
  };

  if (!order.qty || order.qty < minQty) return { state: input, error: `Cantidad mínima: ${minQty}` };
  if (order.type === 'LIMIT' && (!order.price || order.price <= 0)) return { state: input, error: 'Indica un precio límite' };
  if ((order.type === 'STOP_MARKET' || order.type === 'TAKE_PROFIT_MARKET') && (!order.stopPrice || order.stopPrice <= 0)) {
    return { state: input, error: 'Indica un precio de activación' };
  }

  const marks = market.marks || {};
  const pos = state.positions[order.symbol];
  const isOpposite = pos && pos.side !== (order.side === 'BUY' ? 'LONG' : 'SHORT');
  if (order.reduceOnly && !isOpposite) return { state: input, error: 'Solo reducción: no hay posición contraria' };

  const refPrice = order.price || order.stopPrice ||
    (order.side === 'BUY' ? market.bestAsk : market.bestBid) ||
    marks[order.symbol]?.mark || marks[order.symbol]?.last || 0;
  if (!refPrice) return { state: input, error: 'Sin precio de mercado disponible' };

  const isLongOrder = order.side === 'BUY';
  if (order.takeProfit && (isLongOrder ? order.takeProfit <= refPrice : order.takeProfit >= refPrice)) {
    return { state: input, error: 'El Take Profit debe estar a favor de la posición' };
  }
  if (order.stopLoss && (isLongOrder ? order.stopLoss >= refPrice : order.stopLoss <= refPrice)) {
    return { state: input, error: 'El Stop Loss debe estar en contra de la posición' };
  }

  const closeQty = isOpposite ? Math.min(pos.qty, order.qty) : 0;
  const openQty = order.qty - closeQty;
  const requiredMargin = (openQty * refPrice) / order.leverage;
  const fee = order.qty * refPrice * FEE_TAKER;
  const avail = availableBalance(state, marks);
  if (openQty > 1e-9 && requiredMargin + fee > avail + 1e-8) {
    return { state: input, error: `Margen insuficiente (necesitas ~${(requiredMargin + fee).toFixed(2)} USDT, disponible ${avail.toFixed(2)})` };
  }

  if (order.type === 'MARKET') {
    const fillPrice = (order.side === 'BUY' ? market.bestAsk : market.bestBid) || marks[order.symbol]?.last || refPrice;
    return applyFill(state, order, fillPrice, false, 'FILLED', now);
  }

  if (order.type === 'LIMIT') {
    const crossPrice = order.side === 'BUY'
      ? (market.bestAsk || marks[order.symbol]?.last || Infinity)
      : (market.bestBid || marks[order.symbol]?.last || 0);
    const marketable = order.side === 'BUY' ? order.price >= crossPrice : order.price <= crossPrice;
    if (marketable) {
      return applyFill(state, order, crossPrice, false, 'FILLED', now);
    }
  }

  state.openOrders.unshift(order);
  return { state, event: { type: 'order', order }, order };
}

export function checkOrders(input, markets = {}, now = Date.now()) {
  let state = input;
  const events = [];
  let changed = false;

  const working = clone(state);
  const remaining = [];
  for (const order of working.openOrders) {
    const m = markets[order.symbol];
    if (!m) {
      remaining.push(order);
      continue;
    }
    const ref = m.mark ?? m.last;
    let trigger = false;
    let fillPrice = order.price || order.stopPrice;
    let maker = false;

    if (order.type === 'LIMIT') {
      const cross = order.side === 'BUY' ? (m.bestAsk ?? ref) : (m.bestBid ?? ref);
      trigger = order.side === 'BUY' ? cross <= order.price : cross >= order.price;
      fillPrice = order.price;
      maker = true;
    } else if (order.type === 'STOP_MARKET') {
      trigger = order.side === 'BUY' ? ref >= order.stopPrice : ref <= order.stopPrice;
      fillPrice = ref;
    } else if (order.type === 'TAKE_PROFIT_MARKET') {
      trigger = order.side === 'BUY' ? ref <= order.stopPrice : ref >= order.stopPrice;
      fillPrice = ref;
    }

    if (trigger) {
      const pos = working.positions[order.symbol];
      const opposite = pos && pos.side !== (order.side === 'BUY' ? 'LONG' : 'SHORT');
      if (order.reduceOnly && !opposite) {
        remaining.push(order);
        continue;
      }
      const result = applyFill(working, order, fillPrice, maker, 'FILLED', now);
      working.balance = result.state.balance;
      working.positions = result.state.positions;
      working.history = result.state.history;
      changed = true;
      if (result.event) events.push(result.event);
    } else {
      remaining.push(order);
    }
  }
  if (changed) {
    working.openOrders = remaining;
    state = working;
  }

  // TP/SL de posición y liquidación
  for (const pos of Object.values(state.positions)) {
    const m = markets[pos.symbol];
    const mark = m?.mark ?? m?.last;
    if (!mark) continue;

    if ((pos.side === 'LONG' && mark <= pos.liqPrice) || (pos.side === 'SHORT' && mark >= pos.liqPrice)) {
      const copy = clone(state);
      const loss = -positionMargin(pos);
      copy.balance += loss;
      delete copy.positions[pos.symbol];
      addHistory(copy, {
        symbol: pos.symbol,
        side: pos.side === 'LONG' ? 'SELL' : 'BUY',
        qty: pos.qty,
        price: pos.liqPrice,
        leverage: pos.leverage,
        fee: 0,
        realizedPnl: loss,
        kind: 'CLOSE',
        status: 'LIQUIDATED',
        note: 'LIQUIDACIÓN',
        time: now,
      });
      state = copy;
      events.push({ type: 'liquidation', symbol: pos.symbol, pnl: loss, note: 'LIQUIDACIÓN' });
      continue;
    }

    const hitTp = pos.takeProfit && (pos.side === 'LONG' ? mark >= pos.takeProfit : mark <= pos.takeProfit);
    const hitSl = pos.stopLoss && (pos.side === 'LONG' ? mark <= pos.stopLoss : mark >= pos.stopLoss);
    if (hitTp || hitSl) {
      const price = hitTp ? pos.takeProfit : pos.stopLoss;
      const result = closePositionInternal(clone(state), pos.symbol, price, now, hitTp ? 'TAKE PROFIT' : 'STOP LOSS');
      state = result.state;
      events.push(result.event);
    }
  }

  return { state, events, changed: changed || events.length > 0 };
}

export function cancelOrder(input, id) {
  const state = clone(input);
  state.openOrders = state.openOrders.filter((o) => o.id !== id);
  return state;
}

export function cancelAllOrders(input, symbol) {
  const state = clone(input);
  state.openOrders = symbol ? state.openOrders.filter((o) => o.symbol !== symbol) : [];
  return state;
}

export function closePosition(input, symbol, market = {}) {
  const pos = input.positions[symbol];
  if (!pos) return { state: input, error: 'No hay posición abierta' };
  const marks = market.marks || {};
  const price = (pos.side === 'LONG' ? market.bestBid : market.bestAsk) ||
    marks[symbol]?.last || marks[symbol]?.mark || pos.entryPrice;
  const result = closePositionInternal(clone(input), symbol, price, Date.now(), 'CERRADA MANUALMENTE');
  return result;
}

export function setPositionTpSl(input, symbol, takeProfit, stopLoss) {
  const pos = input.positions[symbol];
  if (!pos) return { state: input, error: 'No hay posición abierta' };
  const state = clone(input);
  state.positions[symbol] = {
    ...pos,
    takeProfit: takeProfit > 0 ? Number(takeProfit) : null,
    stopLoss: stopLoss > 0 ? Number(stopLoss) : null,
  };
  return { state };
}

export function updateLeverage(input, symbol, leverage, marks = {}) {
  const state = clone(input);
  const max = state.positions[symbol]?.leverage || 125;
  const lev = Math.min(Math.max(1, Number(leverage) || 1), max);
  if (state.positions[symbol]) {
    const mark = marks[symbol]?.mark || state.positions[symbol].entryPrice;
    const entry = state.positions[symbol].entryPrice;
    const minLevForMargin = (state.positions[symbol].qty * entry) / Math.max(1, state.balance + totalUnrealized(state, marks));
    const effective = Math.max(lev, Math.ceil(minLevForMargin));
    if (effective > max) return { state: input, error: 'Apalancamiento no permitido para el margen actual' };
    state.positions[symbol] = {
      ...state.positions[symbol],
      leverage: effective,
      liqPrice: calcLiqPrice(entry, effective, state.positions[symbol].side),
    };
  }
  return { state, leverage: lev };
}
