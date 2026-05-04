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

interface CandlestickChartProps {
  candles: Candle[];
  /** Current live bid from WebSocket — updates the last candle in real-time */
  livePrice?: number | null;
  symbol: string;
  /** Stop Loss price level — shown as a draggable red dashed line */
  sl?: number | null;
  /** Take Profit price level — shown as a draggable green dashed line */
  tp?: number | null;
  /** Called with the new price after user drags the SL line */
  onSlChange?: (price: number) => void;
  /** Called with the new price after user drags the TP line */
  onTpChange?: (price: number) => void;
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

/** Convert a chart-relative Y pixel to a price using linear interpolation */
function yToPrice(
  y: number,
  series: ISeriesApi<"Candlestick">,
  refPrice: number,
): number {
  const step = refPrice * 0.01;                                // 1% step
  const y1 = series.priceToCoordinate(refPrice);
  const y2 = series.priceToCoordinate(refPrice + step);
  if (y1 == null || y2 == null || y1 === y2) return refPrice;
  return refPrice + ((y - y1) * step) / (y2 - y1);
}

/** Round a price to the correct decimal places for the symbol */
function roundPrice(price: number): number {
  const dp = price > 100 ? 2 : 5;
  return parseFloat(price.toFixed(dp));
}

const DRAG_THRESHOLD = 8; // px within which a line is considered "hit"

export function CandlestickChart({
  candles, livePrice, symbol,
  sl, tp, onSlChange, onTpChange,
}: CandlestickChartProps) {
  const containerRef   = useRef<HTMLDivElement>(null);
  const chartRef       = useRef<IChartApi | null>(null);
  const candleSerRef   = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volSerRef      = useRef<ISeriesApi<"Histogram"> | null>(null);
  const liveCandleRef  = useRef<CandlestickData | null>(null);

  // Price line handles
  const slLineRef = useRef<IPriceLine | null>(null);
  const tpLineRef = useRef<IPriceLine | null>(null);

  // Drag state — use refs so event handlers don't go stale
  const draggingRef     = useRef<"sl" | "tp" | null>(null);
  const slRef           = useRef(sl);
  const tpRef           = useRef(tp);
  const onSlChangeRef   = useRef(onSlChange);
  const onTpChangeRef   = useRef(onTpChange);

  // Keep refs in sync with props
  useEffect(() => { slRef.current = sl; }, [sl]);
  useEffect(() => { tpRef.current = tp; }, [tp]);
  useEffect(() => { onSlChangeRef.current = onSlChange; }, [onSlChange]);
  useEffect(() => { onTpChangeRef.current = onTpChange; }, [onTpChange]);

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
        timeVisible: true,
        secondsVisible: false,
      },
      handleScale: { axisPressedMouseMove: true },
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
      slLineRef.current    = null;
      tpLineRef.current    = null;
    };
  }, []);

  useEffect(() => {
    const cleanup = initChart();
    return cleanup;
  }, [initChart]);

  // ── Load candle data whenever candles / symbol change ───────────────────
  useEffect(() => {
    if (!candleSerRef.current || !volSerRef.current || candles.length === 0) return;

    const sorted    = [...candles].sort((a, b) => toUTC(a.time) - toUTC(b.time));
    const candleData = sorted.map(toCandleData);
    const volData    = sorted.map((c, i) =>
      toVolumeData(c, i === 0 ? true : c.close >= sorted[i - 1].close)
    );

    candleSerRef.current.setData(candleData);
    volSerRef.current.setData(volData);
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

  // ── SL price line — create / update / remove ────────────────────────────
  useEffect(() => {
    const ser = candleSerRef.current;
    if (!ser) return;

    if (sl != null && sl > 0) {
      if (slLineRef.current) {
        slLineRef.current.applyOptions({ price: sl });
      } else {
        slLineRef.current = ser.createPriceLine({
          price:              sl,
          color:              "#ff1744",
          lineWidth:          1,
          lineStyle:          LineStyle.Dashed,
          axisLabelVisible:   true,
          title:              "⬡ SL",
        });
      }
    } else {
      if (slLineRef.current) {
        ser.removePriceLine(slLineRef.current);
        slLineRef.current = null;
      }
    }
  }, [sl]);

  // ── TP price line — create / update / remove ────────────────────────────
  useEffect(() => {
    const ser = candleSerRef.current;
    if (!ser) return;

    if (tp != null && tp > 0) {
      if (tpLineRef.current) {
        tpLineRef.current.applyOptions({ price: tp });
      } else {
        tpLineRef.current = ser.createPriceLine({
          price:              tp,
          color:              "#00c853",
          lineWidth:          1,
          lineStyle:          LineStyle.Dashed,
          axisLabelVisible:   true,
          title:              "⬡ TP",
        });
      }
    } else {
      if (tpLineRef.current) {
        ser.removePriceLine(tpLineRef.current);
        tpLineRef.current = null;
      }
    }
  }, [tp]);

  // ── Drag-to-adjust SL/TP lines ──────────────────────────────────────────
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    /** Get relative Y from a mouse event */
    const relY = (e: MouseEvent) => e.clientY - el.getBoundingClientRect().top;

    /** Get the Y pixel for a price level (null if not in view) */
    const priceToY = (price: number): number | null => {
      const coord = candleSerRef.current?.priceToCoordinate(price);
      return coord ?? null;
    };

    /** Which line (if any) is closest to y within threshold? */
    const hitTest = (y: number): "sl" | "tp" | null => {
      const slPrice = slRef.current;
      const tpPrice = tpRef.current;
      const slY = slPrice != null && slPrice > 0 ? priceToY(slPrice) : null;
      const tpY = tpPrice != null && tpPrice > 0 ? priceToY(tpPrice) : null;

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
      e.stopPropagation(); // prevent chart pan
      e.preventDefault();
      el.style.cursor = "ns-resize";
    };

    const handleMouseMove = (e: MouseEvent) => {
      const y = relY(e);

      if (draggingRef.current) {
        const ser = candleSerRef.current;
        const ref = liveCandleRef.current?.close ?? livePrice ?? 1;
        if (!ser || !ref) return;

        const newPrice = yToPrice(y, ser, ref);

        if (draggingRef.current === "sl" && slLineRef.current) {
          slLineRef.current.applyOptions({ price: newPrice });
        } else if (draggingRef.current === "tp" && tpLineRef.current) {
          tpLineRef.current.applyOptions({ price: newPrice });
        }
      } else {
        // Update cursor style based on proximity
        const hit = hitTest(y);
        el.style.cursor = hit ? "ns-resize" : "";
      }
    };

    const handleMouseUp = (e: MouseEvent) => {
      if (!draggingRef.current) return;

      const y = relY(e);
      const ser = candleSerRef.current;
      const ref = liveCandleRef.current?.close ?? livePrice ?? 1;

      if (ser && ref) {
        const newPrice = roundPrice(yToPrice(y, ser, ref));
        if (draggingRef.current === "sl") {
          onSlChangeRef.current?.(newPrice);
        } else {
          onTpChangeRef.current?.(newPrice);
        }
      }

      draggingRef.current = null;
      el.style.cursor = "";
    };

    const handleMouseLeave = () => {
      if (!draggingRef.current) {
        el.style.cursor = "";
      }
    };

    // mousedown on the chart container; move/up on window so dragging outside
    // the chart still works
    el.addEventListener("mousedown", handleMouseDown);
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    el.addEventListener("mouseleave", handleMouseLeave);

    return () => {
      el.removeEventListener("mousedown", handleMouseDown);
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      el.removeEventListener("mouseleave", handleMouseLeave);
    };
  // Re-register only when the chart is (re)created, not on every sl/tp change —
  // we use refs for sl/tp/callbacks to keep handlers stable.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candleSerRef.current]);

  return (
    <div ref={containerRef} className="w-full h-full select-none" />
  );
}
