import { useEffect, useRef, useCallback } from "react";
import {
  createChart,
  CandlestickSeries,
  HistogramSeries,
  type IChartApi,
  type ISeriesApi,
  type CandlestickData,
  type HistogramData,
  type UTCTimestamp,
} from "lightweight-charts";

interface Candle {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface CandlestickChartProps {
  candles: Candle[];
  /** Current live bid from WebSocket — updates the last candle in real-time */
  livePrice?: number | null;
  symbol: string;
}

function toUTC(iso: string): UTCTimestamp {
  return Math.floor(new Date(iso).getTime() / 1000) as UTCTimestamp;
}

function toCandleData(c: Candle): CandlestickData {
  return { time: toUTC(c.time), open: c.open, high: c.high, low: c.low, close: c.close };
}

function toVolumeData(c: Candle, isUp: boolean): HistogramData {
  return {
    time: toUTC(c.time),
    value: c.volume,
    color: isUp ? "rgba(0, 200, 83, 0.35)" : "rgba(255, 23, 68, 0.35)",
  };
}

export function CandlestickChart({ candles, livePrice, symbol }: CandlestickChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef     = useRef<IChartApi | null>(null);
  const candleSerRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volSerRef    = useRef<ISeriesApi<"Histogram"> | null>(null);
  const liveCandleRef = useRef<CandlestickData | null>(null);

  // ── Create chart once ───────────────────────────────────────────────────
  const initChart = useCallback(() => {
    if (!containerRef.current || chartRef.current) return;

    const chart = createChart(containerRef.current, {
      layout: {
        background: { color: "transparent" },
        textColor: "hsl(215 20% 65%)",
        fontFamily: "ui-monospace, 'Cascadia Code', monospace",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: "rgba(255,255,255,0.04)" },
        horzLines: { color: "rgba(255,255,255,0.04)" },
      },
      crosshair: {
        vertLine: { color: "rgba(255,255,255,0.3)", labelBackgroundColor: "#1e2533" },
        horzLine: { color: "rgba(255,255,255,0.3)", labelBackgroundColor: "#1e2533" },
      },
      rightPriceScale: {
        borderColor: "rgba(255,255,255,0.08)",
        textColor: "hsl(215 20% 55%)",
        scaleMargins: { top: 0.08, bottom: 0.28 },
      },
      timeScale: {
        borderColor: "rgba(255,255,255,0.08)",
        textColor: "hsl(215 20% 55%)",
        timeVisible: true,
        secondsVisible: false,
        fixLeftEdge: false,
        fixRightEdge: false,
      },
      handleScale: { axisPressedMouseMove: true },
      handleScroll: { mouseWheel: true, pressedMouseMove: true },
    });

    // Candlestick series
    const candleSer = chart.addSeries(CandlestickSeries, {
      upColor:        "#00c853",
      downColor:      "#ff1744",
      borderUpColor:  "#00c853",
      borderDownColor:"#ff1744",
      wickUpColor:    "#00c853",
      wickDownColor:  "#ff1744",
    });

    // Volume histogram — pinned to the bottom 25% of the pane
    const volSer = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "volume",
    });
    chart.priceScale("volume").applyOptions({
      scaleMargins: { top: 0.78, bottom: 0 },
    });

    chartRef.current    = chart;
    candleSerRef.current = candleSer;
    volSerRef.current    = volSer;

    // Resize observer
    const ro = new ResizeObserver(() => {
      if (containerRef.current && chartRef.current) {
        chartRef.current.resize(
          containerRef.current.clientWidth,
          containerRef.current.clientHeight,
        );
      }
    });
    ro.observe(containerRef.current);

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current     = null;
      candleSerRef.current = null;
      volSerRef.current    = null;
      liveCandleRef.current = null;
    };
  }, []);

  useEffect(() => {
    const cleanup = initChart();
    return cleanup;
  }, [initChart]);

  // ── Load candle data whenever candles / symbol change ───────────────────
  useEffect(() => {
    if (!candleSerRef.current || !volSerRef.current || candles.length === 0) return;

    const sorted = [...candles].sort((a, b) => toUTC(a.time) - toUTC(b.time));

    const candleData = sorted.map(toCandleData);
    const last = sorted[sorted.length - 1];
    const isUp = last.close >= last.open;
    const volData = sorted.map((c, i) =>
      toVolumeData(c, i === 0 ? true : c.close >= sorted[i - 1].close)
    );

    candleSerRef.current.setData(candleData);
    volSerRef.current.setData(volData);

    // Keep a mutable copy of the last candle for live tick updates
    liveCandleRef.current = { ...candleData[candleData.length - 1] };

    chartRef.current?.timeScale().fitContent();
  }, [candles, symbol]);

  // ── Live tick: update the last candle in real-time ──────────────────────
  useEffect(() => {
    if (livePrice == null || !candleSerRef.current || !liveCandleRef.current) return;

    const lc = liveCandleRef.current;
    const updated: CandlestickData = {
      time:  lc.time,
      open:  lc.open,
      high:  Math.max(lc.high, livePrice),
      low:   Math.min(lc.low,  livePrice),
      close: livePrice,
    };
    liveCandleRef.current = updated;
    candleSerRef.current.update(updated);
  }, [livePrice]);

  return (
    <div ref={containerRef} className="w-full h-full" />
  );
}
