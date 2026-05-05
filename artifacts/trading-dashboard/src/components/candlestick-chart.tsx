import { useEffect, useRef, useCallback } from "react";
import {
  createChart,
  CandlestickSeries,
  HistogramSeries,
  LineStyle,
  type IChartApi,
  type ISeriesApi,
  type CandlestickData,
  type HistogramData,
  type UTCTimestamp,
  type IPriceLine,
} from "lightweight-charts";

interface Candle {
  time: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface ExtraLine {
  price: number;
  color: string;
  title: string;
  lineStyle?: LineStyle;
  lineWidth?: 1 | 2 | 3 | 4;
}

interface CandlestickChartProps {
  candles: Candle[];
  livePrice?: number | null;
  symbol: string;
  sl?: number | null;
  tp?: number | null;
  onSlChange?: (price: number) => void;
  onTpChange?: (price: number) => void;
  /** Fixed (non-draggable) price lines — e.g. open trade entry / SL / TP */
  extraLines?: ExtraLine[];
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
    color: isUp ? "rgba(0,200,83,0.35)" : "rgba(255,23,68,0.35)",
  };
}

/** Linear interpolation: pixel Y → price */
function yToPrice(y: number, series: ISeriesApi<"Candlestick">, refPrice: number): number {
  const step = refPrice * 0.005;
  const y1 = series.priceToCoordinate(refPrice);
  const y2 = series.priceToCoordinate(refPrice + step);
  if (y1 == null || y2 == null || y1 === y2) return refPrice;
  return refPrice + ((y - y1) * step) / (y2 - y1);
}

function roundPrice(price: number): number {
  const d = price > 100 ? 2 : 5;
  return parseFloat(price.toFixed(d));
}

const DRAG_THRESHOLD = 10; // px

export function CandlestickChart({
  candles, livePrice, symbol,
  sl, tp, onSlChange, onTpChange,
  extraLines,
}: CandlestickChartProps) {
  const containerRef  = useRef<HTMLDivElement>(null);
  const chartRef      = useRef<IChartApi | null>(null);
  const candleSerRef  = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volSerRef     = useRef<ISeriesApi<"Histogram"> | null>(null);
  const liveCandleRef = useRef<CandlestickData | null>(null);

  const slLineRef = useRef<IPriceLine | null>(null);
  const tpLineRef = useRef<IPriceLine | null>(null);
  // Extra lines keyed by index; cleared and rebuilt on each extraLines change
  const extraLineRefs = useRef<IPriceLine[]>([]);

  // Stable refs for drag handlers (avoid stale closures)
  const slRef         = useRef(sl);
  const tpRef         = useRef(tp);
  const onSlChangeRef = useRef(onSlChange);
  const onTpChangeRef = useRef(onTpChange);
  const livePriceRef  = useRef(livePrice);
  const draggingRef   = useRef<"sl" | "tp" | null>(null);

  useEffect(() => { slRef.current         = sl;          }, [sl]);
  useEffect(() => { tpRef.current         = tp;          }, [tp]);
  useEffect(() => { onSlChangeRef.current = onSlChange;  }, [onSlChange]);
  useEffect(() => { onTpChangeRef.current = onTpChange;  }, [onTpChange]);
  useEffect(() => { livePriceRef.current  = livePrice;   }, [livePrice]);

  // ── Create chart once ────────────────────────────────────────────────────
  useEffect(() => {
    if (!containerRef.current || chartRef.current) return;

    const el = containerRef.current;

    const chart = createChart(el, {
      layout: {
        background:  { color: "transparent" },
        textColor:   "hsl(215 20% 65%)",
        fontFamily:  "ui-monospace, 'Cascadia Code', monospace",
        fontSize:    11,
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
        borderColor:  "rgba(255,255,255,0.08)",
        textColor:    "hsl(215 20% 55%)",
        scaleMargins: { top: 0.08, bottom: 0.28 },
      },
      timeScale: {
        borderColor:    "rgba(255,255,255,0.08)",
        timeVisible:    true,
        secondsVisible: false,
      },
      handleScale:  { axisPressedMouseMove: true },
      handleScroll: { mouseWheel: true, pressedMouseMove: true },
    });

    const candleSer = chart.addSeries(CandlestickSeries, {
      upColor:         "#00c853",
      downColor:       "#ff1744",
      borderUpColor:   "#00c853",
      borderDownColor: "#ff1744",
      wickUpColor:     "#00c853",
      wickDownColor:   "#ff1744",
    });

    const volSer = chart.addSeries(HistogramSeries, {
      priceFormat:  { type: "volume" },
      priceScaleId: "volume",
    });
    chart.priceScale("volume").applyOptions({
      scaleMargins: { top: 0.78, bottom: 0 },
    });

    chartRef.current     = chart;
    candleSerRef.current = candleSer;
    volSerRef.current    = volSer;

    // ── Drag-to-adjust SL/TP ────────────────────────────────────────────
    const relY = (e: MouseEvent) => e.clientY - el.getBoundingClientRect().top;

    const priceToY = (price: number): number | null => {
      const coord = candleSer.priceToCoordinate(price);
      return coord ?? null;
    };

    const hitTest = (y: number): "sl" | "tp" | null => {
      const slP = slRef.current;
      const tpP = tpRef.current;
      const slY  = slP != null && slP > 0 ? priceToY(slP) : null;
      const tpY  = tpP != null && tpP > 0 ? priceToY(tpP) : null;
      const slDist = slY != null ? Math.abs(y - slY) : Infinity;
      const tpDist = tpY != null ? Math.abs(y - tpY) : Infinity;
      if (slDist < DRAG_THRESHOLD && slDist <= tpDist) return "sl";
      if (tpDist < DRAG_THRESHOLD && tpDist <= slDist) return "tp";
      return null;
    };

    const handleMouseDown = (e: MouseEvent) => {
      const hit = hitTest(relY(e));
      if (!hit) return;
      draggingRef.current = hit;
      e.stopPropagation();
      e.preventDefault();
      el.style.cursor = "ns-resize";
    };

    const handleMouseMove = (e: MouseEvent) => {
      const y = relY(e);
      if (draggingRef.current) {
        const ref = liveCandleRef.current?.close ?? livePriceRef.current ?? 1;
        const newPrice = yToPrice(y, candleSer, ref);
        if (draggingRef.current === "sl" && slLineRef.current) {
          slLineRef.current.applyOptions({ price: newPrice });
        } else if (draggingRef.current === "tp" && tpLineRef.current) {
          tpLineRef.current.applyOptions({ price: newPrice });
        }
      } else {
        el.style.cursor = hitTest(y) ? "ns-resize" : "";
      }
    };

    const handleMouseUp = (e: MouseEvent) => {
      if (!draggingRef.current) return;
      const y   = relY(e);
      const ref = liveCandleRef.current?.close ?? livePriceRef.current ?? 1;
      const newPrice = roundPrice(yToPrice(y, candleSer, ref));
      if (draggingRef.current === "sl") {
        onSlChangeRef.current?.(newPrice);
      } else {
        onTpChangeRef.current?.(newPrice);
      }
      draggingRef.current = null;
      el.style.cursor = "";
    };

    const handleMouseLeave = () => {
      if (!draggingRef.current) el.style.cursor = "";
    };

    el.addEventListener("mousedown",    handleMouseDown);
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup",   handleMouseUp);
    el.addEventListener("mouseleave",   handleMouseLeave);

    // ── Resize observer ──────────────────────────────────────────────────
    const ro = new ResizeObserver(() => {
      if (el && chartRef.current) {
        chartRef.current.resize(el.clientWidth, el.clientHeight);
      }
    });
    ro.observe(el);

    return () => {
      el.removeEventListener("mousedown",    handleMouseDown);
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup",   handleMouseUp);
      el.removeEventListener("mouseleave",   handleMouseLeave);
      ro.disconnect();
      chart.remove();
      chartRef.current      = null;
      candleSerRef.current  = null;
      volSerRef.current     = null;
      liveCandleRef.current = null;
      slLineRef.current     = null;
      tpLineRef.current     = null;
      extraLineRefs.current = [];
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // only run once

  // ── Load candle data ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!candleSerRef.current || !volSerRef.current || candles.length === 0) return;
    const sorted     = [...candles].sort((a, b) => toUTC(a.time) - toUTC(b.time));
    const candleData = sorted.map(toCandleData);
    const volData    = sorted.map((c, i) =>
      toVolumeData(c, i === 0 ? true : c.close >= sorted[i - 1].close),
    );
    candleSerRef.current.setData(candleData);
    volSerRef.current.setData(volData);
    liveCandleRef.current = { ...candleData[candleData.length - 1] };
    chartRef.current?.timeScale().fitContent();
  }, [candles, symbol]);

  // ── Live tick ────────────────────────────────────────────────────────────
  useEffect(() => {
    if (livePrice == null || !candleSerRef.current || !liveCandleRef.current) return;
    const lc = liveCandleRef.current;
    const updated: CandlestickData = {
      time:  lc.time,
      open:  lc.open,
      high:  Math.max(lc.high, livePrice),
      low:   Math.min(lc.low, livePrice),
      close: livePrice,
    };
    liveCandleRef.current = updated;
    candleSerRef.current.update(updated);
  }, [livePrice]);

  // ── SL price line ─────────────────────────────────────────────────────────
  useEffect(() => {
    const ser = candleSerRef.current;
    if (!ser) return;
    if (sl != null && sl > 0) {
      if (slLineRef.current) {
        slLineRef.current.applyOptions({ price: sl });
      } else {
        slLineRef.current = ser.createPriceLine({
          price:            sl,
          color:            "#ff1744",
          lineWidth:        1,
          lineStyle:        LineStyle.Dashed,
          axisLabelVisible: true,
          title:            "SL ↕",
        });
      }
    } else {
      if (slLineRef.current) {
        ser.removePriceLine(slLineRef.current);
        slLineRef.current = null;
      }
    }
  }, [sl]);

  // ── TP price line ─────────────────────────────────────────────────────────
  useEffect(() => {
    const ser = candleSerRef.current;
    if (!ser) return;
    if (tp != null && tp > 0) {
      if (tpLineRef.current) {
        tpLineRef.current.applyOptions({ price: tp });
      } else {
        tpLineRef.current = ser.createPriceLine({
          price:            tp,
          color:            "#00c853",
          lineWidth:        1,
          lineStyle:        LineStyle.Dashed,
          axisLabelVisible: true,
          title:            "TP ↕",
        });
      }
    } else {
      if (tpLineRef.current) {
        ser.removePriceLine(tpLineRef.current);
        tpLineRef.current = null;
      }
    }
  }, [tp]);

  // ── Extra (fixed) price lines for open positions ───────────────────────────
  useEffect(() => {
    const ser = candleSerRef.current;
    if (!ser) return;

    // Remove all previous extra lines
    for (const line of extraLineRefs.current) {
      try { ser.removePriceLine(line); } catch { /* already removed */ }
    }
    extraLineRefs.current = [];

    if (!extraLines?.length) return;

    for (const cfg of extraLines) {
      const line = ser.createPriceLine({
        price:            cfg.price,
        color:            cfg.color,
        lineWidth:        cfg.lineWidth ?? 1,
        lineStyle:        cfg.lineStyle ?? LineStyle.Solid,
        axisLabelVisible: true,
        title:            cfg.title,
      });
      extraLineRefs.current.push(line);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extraLines]);

  return (
    <div
      ref={containerRef}
      className="w-full h-full select-none"
      title="Drag the SL/TP lines to adjust price levels"
    />
  );
}
