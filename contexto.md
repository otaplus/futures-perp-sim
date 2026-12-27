# Contexto del proyecto · Futures Sim

> Documento de traspaso para continuar el desarrollo desde aquí, en otro equipo o con otra IA.
> Léelo completo antes de modificar código: contiene las reglas de producto, la arquitectura, los modelos de datos, las decisiones ya tomadas y las trampas que ya se resolvieron.

---

## 1. Qué es y qué NO es

**Es:** un simulador de trading de futuros perpetuos (estilo terminal de trading oscuro, USD-M) con **saldo ficticio** y **precios de mercado reales** en vivo. Incluye gráfica de velas, libro de órdenes, operaciones recientes, motor de órdenes/posiciones/liquidaciones y un bot de análisis que **rellena el formulario de orden**.

**No es:** un cliente de trading real. No hay claves API, no se envía ninguna orden a ningún mercado, no hay dinero real.

### Reglas no negociables (pedidas explícitamente por el usuario)

1. **Cero menciones a ningún exchange** en la interfaz, textos, título, favicon, rutas del navegador, mensajes de error, README ni código fuente. El proveedor de datos se configura únicamente en `.env` (archivo excluido del repositorio) y los errores hacia el cliente son genéricos.
2. Aviso de independencia visible en el pie de la app y en el README: «Aplicación independiente · No afiliada a ningún exchange ni proveedor de mercado».
3. **El bot NUNCA envía ni ejecuta órdenes**: solo calcula y rellena campos del formulario (`AUTO · BOT`). El usuario siempre confirma manualmente pulsando «Comprar / Largo» o «Vender / Corto».
4. Dinero simulado + mercado real. Si se cambia la fuente de datos a sintética, debe ser una opción explícita, no la sustitución silenciosa del mercado real.

---

## 2. Estado actual

- **Repositorio:** `https://github.com/otaplus/futures-perp-sim` (público, rama `main`).
- **Stack:** React 19 + Vite 6 + Lightweight Charts 5 + Express 4 + `ws`, JavaScript ESM (sin TypeScript).
- **Funcional hoy:** selector de perpetuos USDT, velas 1m–1d en vivo, EMA/RSI/ATR, libro de órdenes y trades, órdenes Mercado/Límite/Stop Mercado/Take Profit Mercado, apalancamiento, Cross margin, TP/SL, liquidación, PnL/ROE, historial, persistencia local, bot EMA+RSI con autocompletado y auto-rellenado opcional, capturas en `docs/screenshots/`.
- **Compatible:** Windows / Linux / macOS con Node.js ≥ 20.6 (recomendado LTS 22+).

---

## 3. Arranque y configuración

```bat
REM Windows (cmd / PowerShell)
copy .env.example .env
npm install
npm run dev
```

```bash
# Linux / macOS
cp .env.example .env
npm install
npm run dev
```

- Dev: Vite en `http://localhost:5173` + API en `http://localhost:3001`.
- Producción: `npm run build` y `npm start` (sirve `dist/` y la API en `:3001`).
- `.env` (no versionado) define **solo en el servidor**:
  - `MARKET_API_BASE` — base REST del proveedor público de futuros.
  - `MARKET_API_PATH` — prefijo de rutas REST (por defecto `/fapi`).
  - `MARKET_WS_BASE` — base WebSocket de streams.
  - `PORT` — puerto del proxy (por defecto `3001`).
- El navegador **nunca ve** estas URL: solo llama a `/api/market/*` y `/ws`, redirigidos por `vite.config.js` en desarrollo y servidos por Express en producción.

---

## 4. Arquitectura y flujo de datos

```
Navegador (React)
   │  fetch /api/market/v1/*        WebSocket /ws?streams=...
   ▼                                ▼
Vite dev proxy (:5173) ───────────► Express (:3001)
                                      │  whitelist de rutas de solo lectura
                                      │  caché exchangeInfo 5 min
                                      ▼
                              Proveedor público (.env)
                              REST + streams WS
```

Flujo en el cliente (`src/App.jsx`):

1. `getExchangeInfo()` → lista de pares USDT perpetuos, precisión de precio/cantidad, `tickSize`, `stepSize`, `minQty`, `maxLeverage`.
2. `MarketStream` (`src/lib/marketData.js`) abre el WS con `depth20@100ms`, `aggTrade`, `markPrice@1s`, `kline_<interval>` **y además** sondea REST de respaldo (velas cada 2 s, ticker+premium cada 4 s, depth cada 5 s, trades cada 4 s). Este doble camino es deliberado: en algunos entornos los streams `kline`/`aggTrade` no emiten, y la gráfica y los precios deben seguir vivos.
3. Los precios se guardan en `marketRef` (y `market` para render). `buildMarkets(market)` construye el mapa `{ [symbol]: { mark, last, bestBid, bestAsk } }` que usa el motor.
4. Un `setInterval` de 300 ms en `App.jsx` llama a `checkOrders(accountRef.current, marks)` para cruzar órdenes límite/stops/TP/SL y detectar liquidaciones, y además detecta el cierre de vela por cambio de bucket temporal para el auto-rellenado del bot.
5. El estado `account` se persiste en `localStorage` en cada cambio.

---

## 5. Mapa de archivos

| Archivo | Responsabilidad |
| --- | --- |
| `server/index.js` | Proxy REST (`/api/market/*`) con whitelist, caché de `exchangeInfo`, errores sanitizados, proxy WS hacia `/stream` o `/ws` según query, serving de `dist/` en producción |
| `server/start.js` | Lanzador production multiplataforma: fija `NODE_ENV='production'` e importa `server/index.js` |
| `vite.config.js` | Dev server `:5173`, proxy de `/api` y `/ws` a `:3001` |
| `src/App.jsx` | Orquestador: estado global, refs, stream, intervalos, autocompletado, envío manual, toasts, pestañas |
| `src/lib/marketData.js` | `marketApi` (REST), `getExchangeInfo`, `parseKline`, `symbolMeta`, clase `MarketStream` (WS + fallback REST) |
| `src/lib/engine.js` | Motor puro de simulación: órdenes, márgenes, comisiones, PnL, TP/SL, liquidación |
| `src/lib/indicators.js` | `ema`, `rsi`, `atr` (arrays con `null` hasta tener suficientes datos) |
| `src/lib/bot.js` | `DEFAULT_BOT_CONFIG` y `analyzeMarket(candles, config, context)` → `{ signal, draft, reason, metrics, notes }` (sin efectos) |
| `src/lib/storage.js` | Persistencia `localStorage` con claves `perp_sim_*` y migración desde `bfx_sim_*` |
| `src/lib/format.js` | Formateo de precios/cantidades/USDT/porcentajes y `roundToStep` / `stepDecimals` |
| `src/components/TopBar.jsx` | Marca neutra, buscador de pares, estado de conexión, patrimonio, botón de reinicio |
| `src/components/ResetAccountModal.jsx` | Diálogo de reinicio: monto predeterminado de 10.000 USDT o monto personalizado con validación y presets |
| `src/components/MarketStrip.jsx` | Precio Mark, cambio 24h, máximos/mínimos, volumen, funding |
| `src/components/ChartPanel.jsx` | Lightweight Charts v5: velas, volumen, EMA rápida/lenta, price lines (entrada, liq, TP, SL, Mark), selector de intervalo |
| `src/components/OrderBook.jsx` | Profundidad bids/asks con barras acumuladas; clic en precio → orden Límite |
| `src/components/RecentTrades.jsx` | Últimas operaciones de mercado |
| `src/components/OrderForm.jsx` | Formulario manual (lado, tipo, apalancamiento, cantidad, % rápidos, TP/SL, reduceOnly, resumen) con resaltado de campos autocompletados |
| `src/components/BotPanel.jsx` | Configuración de estrategia, señal, métricas RSI/EMA/ATR, botones de análisis/autocompletado, registro de señales |
| `src/components/BottomPanels.jsx` | Tablas de Posiciones (edición TP/SL y apalancamiento), Órdenes abiertas, Historial y Análisis de velas |
| `docs/screenshots/` | 4 capturas reales usadas en el README |
| `.env.example` | Plantilla neutral de configuración del proveedor |
| `contexto.md` | Este documento |

---

## 6. Modelos de datos

### Cuenta (`account`, persistida en `perp_sim_account_v1`)

```js
{
  version: 1,
  balance: 10000,                 // USDT realizados (wallet)
  positions: {
    BTCUSDT: {
      symbol, side: 'LONG'|'SHORT', qty, entryPrice, leverage,
      margin, liqPrice, takeProfit, stopLoss, createdAt, updateTime
    }
  },
  openOrders: [{
    id, symbol, side: 'BUY'|'SELL',
    type: 'MARKET'|'LIMIT'|'STOP_MARKET'|'TAKE_PROFIT_MARKET',
    qty, price, stopPrice, takeProfit, stopLoss,
    leverage, reduceOnly, time
  }],
  history: [{ id, time, symbol, side, qty, price, leverage, fee,
              realizedPnl, kind, status, orderType, note }],
  createdAt
}
```

### Preferencias y bot

- `perp_sim_prefs_v1`: `{ symbol, interval, leverage }`.
- `perp_sim_bot_v1`: configuración de `DEFAULT_BOT_CONFIG` en `src/lib/bot.js`.

### Formulario (`form` en `App.jsx`)

```js
{ side: 'BUY'|'SELL', type, qty: string, price: string, stopPrice: string,
  leverage: number, reduceOnly: bool, takeProfit: string, stopLoss: string }
```

### Resultado del bot

```js
{
  signal: 'LONG'|'SHORT'|'WAIT',
  draft: { symbol, side, type, qty, price, stopPrice, leverage,
           takeProfit, stopLoss, reduceOnly } | null,
  reason: string, notes: string[],
  metrics: { price, emaFast, emaSlow, rsi, atr, cross, crossAge, trend } | null
}
```

---

## 7. Reglas del motor (`src/lib/engine.js`)

- **Constantes:** saldo inicial por defecto `INITIAL_BALANCE = 10_000 USDT` (el botón «Reiniciar cuenta» permite elegir entre ese monto fijo o uno personalizado, validado entre `0.01` y `1_000_000_000` USDT; `createInitialState(amount)` y `resetAccount(amount)` aceptan el monto), `FEE_MAKER = 0.0002`, `FEE_TAKER = 0.0005`, `MMR = 0.005` (mantenimiento simplificado).
- **Modo one-way (netting):** una posición neta por símbolo. Una orden a favor promedia entrada; una contraria reduce, cierra o voltea (`flip`, salvo `reduceOnly`).
- **Márgenes:**
  - `positionMargin = qty * entryPrice / leverage`
  - `usedMargin = Σ positionMargin`
  - `reservedMargin = Σ (qty * (price || stopPrice) / leverage)` de órdenes abiertas
  - `totalUnrealized = Σ (mark - entry) * qty * (LONG ? 1 : -1)`
  - `availableBalance = balance + totalUnrealized - usedMargin - reservedMargin`
- **Liquidación:** `liqPrice = entry * (1 - 1/lev + MMR)` para LONG, `entry * (1 + 1/lev - MMR)` para SHORT. Si el Mark cruza ese precio, la posición se cierra con pérdida igual al margen y se registra `LIQUIDATED`.
- **Precisión:** toda cantidad se redondea a `stepSize` (`roundToStep`) y todo precio a `tickSize` antes de validar.
- **Validación de TP/SL:** TP debe estar a favor de la posición y SL en contra, respecto al precio de referencia; se rechaza la orden si no.
- **Ejecución:** `MARKET` usa `bestAsk` (compra) / `bestBid` (venta). `LIMIT` se ejecuta al instante si es cruzable (taker) o queda en `openOrders` (maker). `STOP_MARKET` / `TAKE_PROFIT_MARKET` se activan por `mark`/`last`.
- **TP/SL de posición:** los campos `takeProfit`/`stopLoss` de la orden se copian a la posición al abrir y `checkOrders` los vigila; también se pueden editar desde la tabla de Posiciones.
- Las funciones del motor son puras: devuelven `{ state, event }` o `{ state, error }` y **nunca mutan** el estado recibido (usan `clone`).

---

## 8. Bot de autocompletado (`src/lib/bot.js`)

Estrategia: **EMA rápida/lenta + RSI + ATR** sobre las velas reales del par e intervalo activos.

- Por defecto: `emaFast=12`, `emaSlow=26`, `rsiPeriod=14`, sobrecompra `70`, sobreventa `30`, `riskPct=2`, `leverage=10`, `tpAtr=2.2`, `slAtr=1.2`, `orderType='MARKET'`, `signalMode='TREND'`, `useTpSl=true`.
- **Modo `TREND`:** señal por cruce de EMAs en las últimas 4 velas (con filtro RSI) o, si no hay cruce, entrada a favor de la tendencia cuando el RSI está en zona sana y el precio no está extendido más de ±0,4 % respecto a la EMA rápida. **Modo `CROSS`:** exige cruce reciente.
- **Tamaño:** `riesgo = available * riskPct/100`; `nominal = riesgo * leverage`; `qty = roundToStep(nominal / price, stepSize)`, limitado al 95 % del margen disponible y a `minQty`.
- **TP/SL:** `price ± ATR * tpAtr` / `price ∓ ATR * slAtr`, redondeados a `tickSize`.
- **Autocompletado:** `autofillForm(draft)` en `App.jsx` actualiza `form`, marca `autofilled[field] = Date.now()` (resaltado dorado + etiqueta `AUTO · BOT` durante 4,5 s), cambia a la pestaña «Orden manual» y lanza un toast recordando que la confirmación es manual.
- **Auto-rellenado opcional:** `autoFill` analiza al detectar cambio de bucket de vela (`lastBucketRef` en `App.jsx`); solo rellena si la señal cambió a LONG/SHORT. No existe en ningún lugar una llamada a `submitOrder` desde el bot.

---

## 9. Trampas ya resueltas (no revertir)

1. **No sombrear `setInterval` global:** el estado del intervalo de la gráfica se llama `setChartInterval` en `App.jsx`. Si se nombra `setInterval`, se pisa el temporizador nativo y las velas/timers mueren (bug real ya corregido).
2. **Rutas del proxy:** Express `/api/market/*` devuelve `req.params[0]` sin barra inicial; `server/index.js` la añade antes de validar contra `ALLOWED_PATHS`. Solo se permiten rutas GET de lectura.
3. **Proxy WS:** debe conectarse a `MARKET_WS_BASE + '/stream' + search` si hay parámetro `streams` (mensajes `{stream, data}`), o `/ws` si no; y reenviar al cliente `data.toString()` para enviar **frames de texto** (si se envía Buffer, `ws` entrega Blob).
4. **Sanitización de errores:** el servidor nunca reenvía el cuerpo de error del proveedor (podría contener su nombre). Responde siempre «El proveedor de datos de mercado no está disponible» / «No se pudo conectar...».
5. **Cero marcas:** no añadir nombres de exchanges, tickers de exchanges ni logos en UI, textos, README, rutas ni claves de almacenamiento. `.env` es el único sitio con la URL del proveedor y está en `.gitignore`.
6. **Windows:** `npm start` usa `node --env-file=.env server/start.js` (nunca `NODE_ENV=production ...` en el script, porque falla en `cmd`/PowerShell).
7. **Detección de cierre de vela:** no depender de `k.closed` del WS (puede no emitir); se detecta por cambio de `Math.floor(Date.now() / INTERVAL_MS[interval])`.
8. **Atribución de la librería gráfica:** Lightweight Charts muestra su propio enlace «Charting by TradingView» por licencia; no es un exchange y debe conservarse.

---

## 10. Limitaciones conocidas

- Margen Cross simplificado (sin bolsa de margen por activo ni aislamiento Isolated).
- `MMR` fijo (0,005) para todos los pares, sin liquidación parcial ni reimbursements del fondo de seguro.
- Sin liquidación de funding ni interest rate sobre posiciones abiertas (solo se muestra el funding del próximo periodo).
- Sin *slippage* por profundidad ni filling parcial de órdenes grandes (se cruzan a mejor bid/ask puntual).
- El PnL de posiciones en pares distintos al activo se actualiza con el precio Mark consultado cada 6 s.
- Una sola cuenta local en `localStorage` (sin backend ni multiusuario).
- No hay tests automatizados en el repositorio (la verificación se hizo con scripts de Playwright + Chrome headless fuera del repo).

---

## 11. Mejoras sugeridas (priorizadas)

1. **Modo demo offline / fallback:** generador sintético de velas y precios con interruptor «Mercado real / Demo» y respaldo automático si el proveedor falla (sin romper la regla de mercado real por defecto).
2. **Tests automatizados:** Vitest para `engine.js`, `indicators.js` y `bot.js` + Playwright para el flujo UI, añadiendo `npm test`.
3. **Backtesting:** reutilizar `analyzeMarket` sobre histórico de `klines` con el motor de `engine.js` para simular estrategias y mostrar curva de equity.
4. **Más estrategias del bot:** reversión a la media (Bollinger/RSI extremos), breakout, y selector en `BotPanel`.
5. **Gestión de riesgo avanzada:** trailing stop, trailing TP, límite de exposición total y stop diario.
6. **Persistencia en servidor / SQLite** para historial y múltiples dispositivos, manteniendo el proxy sin credenciales.
7. **UX:** modo Isolated, recorte de posición parcial (% al cerrar), notificaciones de funding, atajos de teclado, tema configurable y i18n.

---

## 12. Checklist para verificar cambios

```bash
npm run build          # compilación limpia
npm run dev            # abrir http://localhost:5173
```

Comprobación manual rápida en el navegador:

1. Cabecera muestra «Tiempo real» y velas cargadas (sin «Cargando velas...»).
2. Cambiar intervalo y de par (p. ej. ETHUSDT): la gráfica y la precisión de precios/cantidades cambian.
3. Pestaña «Bot autocompletado» → «Solo analizar» muestra EMA/RSI/ATR y razón; «Analizar y rellenar formulario» resalta los campos en dorado con `AUTO · BOT` y **no envía ninguna orden**.
4. Pulsar manualmente «Comprar / Largo» → aparece posición con entrada, Mark, PnL, precio de liquidación y TP/SL; el historial registra la ejecución.
5. Probar orden Límite lejana, cancelarla, cerrar posición, recargar la página y comprobar que persiste todo.
6. `grep -ri "exchange-name" --exclude-dir=node_modules --exclude-dir=dist --exclude=.env .` → sin resultados (ninguna marca).
