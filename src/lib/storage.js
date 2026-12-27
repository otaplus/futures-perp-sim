import { createInitialState } from './engine.js';
import { DEFAULT_BOT_CONFIG } from './bot.js';

const ACCOUNT_KEY = 'bfx_sim_account_v1';
const BOT_KEY = 'bfx_sim_bot_v1';
const PREFS_KEY = 'bfx_sim_prefs_v1';

export function loadAccount() {
  try {
    const raw = localStorage.getItem(ACCOUNT_KEY);
    if (!raw) return createInitialState();
    const parsed = JSON.parse(raw);
    if (parsed?.version !== 1 || typeof parsed.balance !== 'number') return createInitialState();
    return {
      ...createInitialState(),
      ...parsed,
      positions: parsed.positions || {},
      openOrders: parsed.openOrders || [],
      history: parsed.history || [],
    };
  } catch {
    return createInitialState();
  }
}

export function saveAccount(state) {
  try { localStorage.setItem(ACCOUNT_KEY, JSON.stringify(state)); } catch { /* ignore */ }
}

export function resetAccount() {
  const fresh = createInitialState();
  saveAccount(fresh);
  return fresh;
}

export function loadBotConfig() {
  try {
    return { ...DEFAULT_BOT_CONFIG, ...JSON.parse(localStorage.getItem(BOT_KEY) || '{}') };
  } catch {
    return { ...DEFAULT_BOT_CONFIG };
  }
}

export function saveBotConfig(config) {
  try { localStorage.setItem(BOT_KEY, JSON.stringify(config)); } catch { /* ignore */ }
}

export function loadPrefs() {
  try {
    return {
      symbol: 'BTCUSDT',
      interval: '15m',
      leverage: 10,
      ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}'),
    };
  } catch {
    return { symbol: 'BTCUSDT', interval: '15m', leverage: 10 };
  }
}

export function savePrefs(prefs) {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch { /* ignore */ }
}
