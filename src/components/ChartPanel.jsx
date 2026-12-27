import { useEffect, useRef, useState } from 'react';
import {
  createChart, CandlestickSeries, HistogramSeries, LineSeries,
  ColorType, CrosshairMode, LineStyle,
} from 'lightweight-charts';
import { ema } from '../lib/indicators.js';
import { fmtPrice } from '../lib/format.js';

const INTERVALS = ['1m', '5m', '15m', '1h', '4h', '1d'];

function dedupe(candles) {
  const map = new Map();
  for (const c of candles) map.set(Math.floor(c.time / 1000), c);
  return [...map.entries()].sort((a, b) => a[0] - b[0]).map(([, c]) => c);
}

export default function ChartPanel({
  symbol, interval, onIntervalChange, candles, meta,
  position, botConfig, showIndicators, onToggleIndicators,
  markPrice,
}) {
  const containerRef = useRef(null);
  const chartRef = useRef(null);
  const seriesRef = useRef({});
  const linesRef = useRef([]);
  const [hover, setHover] = useState(null);
  const precision = meta?.pricePrecision ?? 2;
  const minMove = 1 / Math.pow(10, precision);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const chart = createChart(el, {
      width: el.clientWidth,
      height: el.clientHeight,
      layout: {
        background: { type: ColorType.Solid, color: '#181a20' },
        textColor: '#848e9c',
        fontFamily: 'Inter, sans-serif',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: 'rgba(43,49,57,.45)' },
        horzLines: { color: 'rgba(43,49,57,.45)' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: '#5e6673', labelBackgroundColor: '#2b3139' },
        horzLine: { color: '#5e6673', labelBackgroundColor: '#2b3139' },
      },
      rightPriceScale: { borderColor: '#2b3139', scaleMargins: { top: 0.08, bottom: 0.22 } },
      timeScale: { borderColor: '#2b3139', timeVisible: true, secondsVisible: false, rightOffset: 6 },
      handleScroll: true,
      handleScale: true,
    });

    const candle = chart.addSeries(CandlestickSeries, {
      upColor: '#0ecb81', downColor: '#f6465d',
      borderUpColor: '#0ecb81', borderDownColor: '#f6465d',
      wickUpColor: '#0ecb81', wickDownColor: '#f6465d',
      priceFormat: { type: 'price', precision, minMove },
    });
    const volume = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' }, priceScaleId: '',
    });
    volume.priceScale().applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
    const emaFast = chart.addSeries(LineSeries, {
      color: '#f0b90b', lineWidth: 1, priceLineVisible: false, lastValueVisible: false,
    });
    const emaSlow = chart.addSeries(LineSeries, {
      color: '#a78bfa', lineWidth: 1, priceLineVisible: false, lastValueVisible: false,
    });

    chart.subscribeCrosshairMove((param) => {
      if (!param.time || !param.seriesData) { setHover(null); return; }
      const c = param.seriesData.get(candle);
      if (c) setHover(c);
    });

    chartRef.current = chart;
    seriesRef.current = { candle, volume, emaFast, emaSlow };

    const ro = new ResizeObserver(() => {
      if (chartRef.current && el.clientWidth && el.clientHeight) {
        chartRef.current.applyOptions({ width: el.clientWidth, height: el.clientHeight });
      }
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = {};
    };
  }, [symbol, interval, precision]);

  useEffect(() => {
    const s = seriesRef.current;
    if (!s.candle || !candles.length) return;
    const clean = dedupe(candles);
    s.candle.setData(clean.map((c) => ({
      time: Math.floor(c.time / 1000), open: c.open, high: c.high, low: c.low, close: c.close,
    })));
    s.volume.setData(clean.map((c) => ({
      time: Math.floor(c.time / 1000), value: c.volume,
      color: c.close >= c.open ? 'rgba(14,203,129,.38)' : 'rgba(246,70,93,.38)',
    })));

    if (showIndicators && clean.length > botConfig.emaSlow) {
      const closes = clean.map((c) => c.close);
      const f = ema(closes, botConfig.emaFast);
      const sl = ema(closes, botConfig.emaSlow);
      const valid = (arr) => clean
        .map((c, i) => (arr[i] == null ? null : { time: Math.floor(c.time / 1000), value: arr[i] }))
        .filter(Boolean);
      s.emaFast.setData(valid(f));
      s.emaSlow.setData(valid(sl));
      s.emaFast.applyOptions({ visible: true });
      s.emaSlow.applyOptions({ visible: true });
    } else {
      s.emaFast.setData([]);
      s.emaSlow.setData([]);
    }
  }, [candles, showIndicators, botConfig.emaFast, botConfig.emaSlow]);

  useEffect(() => {
    const s = seriesRef.current.candle;
    if (!s) return;
    for (const line of linesRef.current) {
      try { s.removePriceLine(line); } catch { /* ignore */ }
    }
    linesRef.current = [];
    const add = (price, color, title, style = LineStyle.Dashed) => {
      if (!price || !Number.isFinite(Number(price))) return;
      linesRef.current.push(s.createPriceLine({
        price: Number(price), color, lineWidth: 1, lineStyle: style,
        axisLabelVisible: true, title,
      }));
    };
    if (position) {
      add(position.entryPrice, '#f0b90b', 'ENTRADA');
      add(position.liqPrice, '#f6465d', 'LIQ.');
      add(position.takeProfit, '#0ecb81', 'TP');
      add(position.stopLoss, '#f6465d', 'SL');
    }
    if (markPrice) add(markPrice, 'rgba(132,142,156,.6)', 'MARK', LineStyle.Dotted);
  }, [position, markPrice, symbol, interval]);

  const shown = hover || candles[candles.length - 1];
  const last = candles[candles.length - 1];
  const chg = shown && last ? ((shown.close - last.open) / last.open) * 100 : 0;

  return (
    <section className="panel chart-panel">
      <div className="panel-head">
        <div className="panel-title">
          {symbol}
          <span className="muted" style={{ fontWeight: 400 }}>Perpetuo USD-M</span>
        </div>
        <div className="chart-toolbar">
          <div className="intervals">
            {INTERVALS.map((iv) => (
              <button
                key={iv}
                className={`interval-btn ${iv === interval ? 'active' : ''}`}
                onClick={() => onIntervalChange(iv)}
              >{iv}</button>
            ))}
          </div>
          <button className={`btn btn-sm ${showIndicators ? 'btn-gold' : ''}`} onClick={onToggleIndicators}>
            EMA {botConfig.emaFast}/{botConfig.emaSlow}
          </button>
        </div>
      </div>
      <div className="chart-wrap">
        <div className="chart-legend mono">
          {shown && <>
            <span>O <b className="up">{fmtPrice(shown.open, precision)}</b></span>
            <span>H <b className="up">{fmtPrice(shown.high, precision)}</b></span>
            <span>L <b className="down">{fmtPrice(shown.low, precision)}</b></span>
            <span>C <b className={chg >= 0 ? 'up' : 'down'}>{fmtPrice(shown.close, precision)}</b></span>
            <span className={chg >= 0 ? 'up' : 'down'}>{chg >= 0 ? '+' : ''}{chg.toFixed(2)}%</span>
          </>}
          {showIndicators && <span className="gold">EMA · indicadores del bot</span>}
        </div>
        <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
        {!candles.length && <div className="chart-overlay-msg">Cargando velas reales de mercado...</div>}
      </div>
    </section>
  );
}
