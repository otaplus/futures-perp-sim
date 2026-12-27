# Futures Sim · Simulador de futuros perpetuos

Simulador de trading de futuros perpetuos con **dinero ficticio** y **datos de mercado reales**: precios, velas, libro de órdenes y operaciones recientes se obtienen en vivo de un proveedor público de datos de mercado. **Nunca se envía ninguna orden ni se usa ninguna clave de cuenta real.**

> **Aviso de independencia:** aplicación educativa independiente, no afiliada, patrocinada ni respaldada por ningún exchange ni proveedor de datos. Todas las marcas pertenecen a sus respectivos titulares.

## Características

- **Mercado real en tiempo real**: selector de pares perpetuos USDT, precio Mark, funding, estadísticas 24h, libro de órdenes (clic en un precio → rellena precio límite) y operaciones recientes.
- **Gráfica de velas en vivo** (Lightweight Charts) con intervalos `1m` a `1d`, volumen, líneas EMA del bot y marcas de entrada, liquidación, TP/SL y precio Mark.
- **Motor de futuros simulado**:
  - Saldo inicial de **10.000 USDT** (o un monto personalizado al pulsar «Reiniciar cuenta»), Cross margin, PnL no realizado, ROE y patrimonio.
  - Largo/Corto con apalancamiento configurable hasta el máximo de cada par.
  - Órdenes **Mercado**, **Límite**, **Stop Mercado** y **Take Profit Mercado**, «Solo reducción», comisiones maker/taker, Take Profit / Stop Loss adjuntos a la posición, cancelación y **liquidación** por precio Mark.
  - Posiciones, órdenes abiertas e historial persistidos en `localStorage`.
- **Bot de autocompletado (EMA + RSI + ATR)**:
  - Analiza las velas reales del par y el intervalo seleccionados.
  - Calcula señal (LARGO / CORTO / ESPERA), tamaño según riesgo % del saldo, apalancamiento y TP/SL con ATR.
  - **Rellena automáticamente los campos del formulario** (resaltados en dorado con etiqueta `AUTO · BOT`) y muestra el razonamiento y los indicadores.
  - **Nunca ejecuta ni envía órdenes**: siempre eres tú quien revisa y pulsa «Comprar / Largo» o «Vender / Corto».
  - Modo opcional de auto-rellenado al cerrar una vela con nueva señal (sin envío automático).
  - Parámetros ajustables: EMA rápida/lenta, período y umbrales RSI, modo «Tendencia + RSI» o «Solo cruces EMA», riesgo %, apalancamiento, TP/SL en múltiplos de ATR y tipo de orden.

## Vistas

| Panel principal | Análisis del bot |
| --- | --- |
| ![Panel principal](docs/screenshots/01-panel-principal.png) | ![Análisis del bot](docs/screenshots/02-bot-analisis.png) |

| Formulario autocompletado | Posición abierta |
| --- | --- |
| ![Formulario autocompletado](docs/screenshots/03-formulario-autocompletado.png) | ![Posición abierta](docs/screenshots/04-posiciones.png) |

## Requisitos

- **Node.js 20.6 o superior** (recomendado LTS 22+; necesario para `--env-file`) y npm.
- Compatible con **Windows, Linux y macOS**.

## Arranque

**Windows (PowerShell o Símbolo del sistema):**

```bat
copy .env.example .env
npm install
npm run dev
```

**Linux / macOS:**

```bash
cp .env.example .env
npm install
npm run dev
```

Abre **http://localhost:5173**. Si `.env` no existe, crea uno a partir de `.env.example` y configura las URL del proveedor de datos antes de arrancar. `npm run dev` levanta simultáneamente:

- Servidor Node/Express en `:3001`: proxy seguro a rutas públicas de datos de mercado y proxy WebSocket.
- Vite en `:5173`: interfaz React, con `/api` y `/ws` redirigidos al servidor Node.

Para producción:

```bash
npm run build
npm start   # sirve dist/ y la API en http://localhost:3001 (funciona también en Windows)
```

## Proveedor de datos

El origen de los datos está configurado **solo en el servidor** (`.env`) y no aparece en la interfaz ni en las peticiones del navegador. Puedes cambiarlo editando `.env` (partiendo de `.env.example`) o con variables de entorno, sin modificar el resto de la aplicación:

```bat
copy .env.example .env
```
(En Linux/macOS: `cp .env.example .env`) y edita `MARKET_API_BASE` / `MARKET_WS_BASE` en `.env`.

| Variable | Descripción |
| --- | --- |
| `MARKET_API_BASE` | URL base del proveedor REST de futuros perpetuos |
| `MARKET_API_PATH` | Prefijo de las rutas REST (por defecto `/fapi`) |
| `MARKET_WS_BASE` | URL base del proveedor de streams WebSocket |
| `PORT` | Puerto del servidor de datos (por defecto `3001`) |

Los mensajes de error devueltos al navegador son genéricos y nunca revelan el proveedor configurado.

El servidor solo expone rutas de lectura (información de símbolos, velas, profundidad, operaciones, ticker y precio Mark).

## Estructura

| Ruta | Contenido |
| --- | --- |
| `server/index.js` | Proxy REST y WebSocket de mercado + serving de `dist/` |
| `src/lib/marketData.js` | Cliente REST, metadatos de símbolos y stream WS con respaldo REST |
| `src/lib/engine.js` | Motor de órdenes, márgenes, comisiones, PnL y liquidaciones |
| `src/lib/indicators.js` | EMA, RSI y ATR |
| `src/lib/bot.js` | Estrategia EMA + RSI → borrador de orden (sin ejecución) |
| `src/lib/storage.js` | Persistencia en `localStorage` |
| `src/components/` | Interfaz: cabecera, gráfica, libro, formulario, posiciones, bot |

## Continuar el desarrollo

Consulta [`contexto.md`](contexto.md): arquitectura, modelos de datos, decisiones de diseño, reglas del motor y del bot, trampas ya resueltas, limitaciones y mejoras pendientes. Está pensado para retomar el proyecto desde cero, en otro equipo o con otra IA.

## Aviso

Herramienta educativa de simulación. Los precios son reales, pero el saldo y las ejecuciones son ficticios y no tienen efecto sobre ningún mercado ni sobre fondos reales.
