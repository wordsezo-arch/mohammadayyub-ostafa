import { useState, useMemo, useRef, useEffect } from "react";
import {
  useGetCandles, getGetCandlesQueryKey,
  useGetTrades, getGetTradesQueryKey,
  useOpenTrade, useCloseTrade,
} from "@workspace/api-client-react";
import { useTradingContext } from "@/contexts/trading-context";
import { CandlestickChart } from "@/components/candlestick-chart";
import { ArrowUp, ArrowDown, Minus, X, Wifi, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";

const TIMEFRAMES = ["M1", "M5", "M15", "M30", "H1", "H4", "D1"] as const;
type Timeframe = typeof TIMEFRAMES[number];

/** Decimal places for a given price level */
const dp = (price: number) => (price > 100 ? 2 : 5);
const fmt = (price: number) => price.toFixed(dp(price));

export default function Terminal() {
  // Active symbol and timeframe live here; activeSymbol is also shared via context
  const { prices, watchlist, connected, activeSymbol, setActiveSymbol } = useTradingContext();

  const [timeframe, setTimeframe] = useState<Timeframe>("M15");
  const [lots, setLots]           = useState("0.1");
  const [sl, setSl]               = useState("");
  const [tp, setTp]               = useState("");

  const queryClient = useQueryClient();
  const { toast }   = useToast();

  const livePrice = prices[activeSymbol] ?? null;
  const isUp = livePrice ? livePrice.bid >= livePrice.prev : true;

  // Flash animation on price tick
  const prevBidRef = useRef<number | null>(null);
  const [flash, setFlash] = useState<"up" | "down" | null>(null);
  useEffect(() => {
    if (!livePrice) return undefined;
    if (prevBidRef.current === null) { prevBidRef.current = livePrice.bid; return undefined; }
    if (livePrice.bid !== prevBidRef.current) {
      setFlash(livePrice.bid > prevBidRef.current ? "up" : "down");
      prevBidRef.current = livePrice.bid;
      const t = setTimeout(() => setFlash(null), 400);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [livePrice]);

  // Reset SL/TP and flash when symbol changes
  useEffect(() => {
    setSl("");
    setTp("");
    prevBidRef.current = null;
    setFlash(null);
  }, [activeSymbol]);

  // ── HTTP: OHLCV candles ─────────────────────────────────────────────────
  const { data: candles, isLoading: candlesLoading } = useGetCandles(
    activeSymbol,
    { timeframe, limit: 120 },
    { query: { queryKey: getGetCandlesQueryKey(activeSymbol, { timeframe }), refetchInterval: 60000 } },
  );

  // ── HTTP: open positions ────────────────────────────────────────────────
  const { data: trades, isLoading: tradesLoading } = useGetTrades({
    query: { queryKey: getGetTradesQueryKey(), refetchInterval: 2000 },
  });

  const openTrade  = useOpenTrade();
  const closeTrade = useCloseTrade();

  const handleOpenTrade = (type: "buy" | "sell") => {
    const slN = sl ? parseFloat(sl) : undefined;
    const tpN = tp ? parseFloat(tp) : undefined;
    openTrade.mutate(
      { data: { symbol: activeSymbol, type, lots: parseFloat(lots), stopLoss: slN, takeProfit: tpN } },
      {
        onSuccess: () => {
          toast({
            title: "Trade Opened",
            description: `${type.toUpperCase()} ${activeSymbol} @ ${livePrice ? fmt(type === "buy" ? livePrice.ask : livePrice.bid) : "—"}${slN ? ` · SL ${fmt(slN)}` : ""}${tpN ? ` · TP ${fmt(tpN)}` : ""}`,
          });
          queryClient.invalidateQueries({ queryKey: getGetTradesQueryKey() });
        },
        onError: (err: Error & { status?: number }) => {
          const msg = err?.status === 401 ? "Please log in to trade." : (err?.message ?? "Unknown error");
          toast({ title: "Failed to open trade", description: msg, variant: "destructive" });
        },
      },
    );
  };

  const handleCloseTrade = (id: number) => {
    closeTrade.mutate(
      { id },
      {
        onSuccess: () => {
          toast({ title: "Trade Closed", description: "Position closed successfully." });
          queryClient.invalidateQueries({ queryKey: getGetTradesQueryKey() });
        },
        onError: () => {
          toast({ title: "Error", description: "Could not close position.", variant: "destructive" });
        },
      },
    );
  };

  // Stable ordered watchlist
  const ORDER = ["XAUUSD", "EURUSD", "GBPUSD", "USDJPY", "BTCUSD", "XAGUSD"];
  const orderedWatchlist = useMemo(
    () => ORDER.map((s) => watchlist.find((w) => w.symbol === s)).filter(Boolean) as typeof watchlist,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [watchlist],
  );

  // ── Contract size per symbol ────────────────────────────────────────────
  const contractSize = useMemo(() => {
    if (activeSymbol === "BTCUSD") return 1;
    if (activeSymbol === "XAUUSD" || activeSymbol === "XAGUSD") return 100;
    return 100000;
  }, [activeSymbol]);

  // ── Quick-set offsets per symbol ─────────────────────────────────────────
  const quickOffsets = useMemo(() => {
    if (activeSymbol === "XAUUSD") return [5, 10, 20];
    if (activeSymbol === "XAGUSD") return [0.1, 0.25, 0.5];
    if (activeSymbol === "USDJPY") return [0.1, 0.25, 0.5];
    if (activeSymbol === "BTCUSD") return [100, 250, 500];
    return [0.0005, 0.001, 0.002];
  }, [activeSymbol]);

  // ── Risk/Reward calculator ───────────────────────────────────────────────
  const rr = useMemo(() => {
    const lotsN = parseFloat(lots  || "0");
    const slN   = parseFloat(sl    || "0");
    const tpN   = parseFloat(tp    || "0");
    const entry = livePrice?.ask ?? livePrice?.bid ?? 0;
    if (!entry || !lotsN || !slN || !tpN) return null;

    const calc = (type: "buy" | "sell") => {
      const risk   = type === "buy" ? entry - slN : slN - entry;
      const reward = type === "buy" ? tpN - entry : entry - tpN;
      if (risk <= 0 || reward <= 0) return null;
      const risk$   = +(risk   * lotsN * contractSize).toFixed(2);
      const reward$ = +(reward * lotsN * contractSize).toFixed(2);
      const ratio   = +(reward / risk).toFixed(2);
      return { risk$, reward$, ratio };
    };

    return { buy: calc("buy"), sell: calc("sell") };
  }, [sl, tp, lots, livePrice, contractSize]);

  return (
    <div className="flex flex-col lg:flex-row h-full">

      {/* ── Watchlist Sidebar ─────────────────────────────────────────────── */}
      <div className="w-full lg:w-72 flex-shrink-0 border-r border-border bg-card flex flex-col">
        <div className="p-3 border-b border-border flex items-center justify-between">
          <span className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Watchlist</span>
          <span title={connected ? "Live" : "Reconnecting…"}>
            {connected
              ? <Wifi className="h-3.5 w-3.5 text-success" />
              : <WifiOff className="h-3.5 w-3.5 text-muted-foreground animate-pulse" />}
          </span>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {orderedWatchlist.length === 0
            ? Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-14 w-full rounded-md" />
              ))
            : orderedWatchlist.map((item) => {
                const up = item.bid > item.prev;
                const dn = item.bid < item.prev;
                return (
                  <button
                    key={item.symbol}
                    onClick={() => setActiveSymbol(item.symbol)}
                    className={`w-full text-left p-3 rounded-md transition-colors flex items-center justify-between ${
                      activeSymbol === item.symbol
                        ? "bg-accent text-accent-foreground ring-1 ring-primary/30"
                        : "hover:bg-muted"
                    }`}
                  >
                    <div>
                      <div className="font-bold text-sm">{item.symbol}</div>
                      <div className="text-xs text-muted-foreground">{item.name}</div>
                    </div>
                    <div className="text-right">
                      <div
                        className={`font-mono font-medium text-sm transition-colors duration-300 ${
                          up ? "text-success" : dn ? "text-destructive" : ""
                        }`}
                      >
                        {fmt(item.bid)}
                      </div>
                      <div
                        className={`text-xs flex items-center justify-end gap-0.5 ${
                          item.trending === "up"   ? "text-success"
                          : item.trending === "down" ? "text-destructive"
                          : "text-muted-foreground"
                        }`}
                      >
                        {item.trending === "up"   && <ArrowUp   className="h-3 w-3" />}
                        {item.trending === "down" && <ArrowDown className="h-3 w-3" />}
                        {item.trending === "flat" && <Minus     className="h-3 w-3" />}
                        {item.changePct > 0 ? "+" : ""}{item.changePct.toFixed(3)}%
                      </div>
                    </div>
                  </button>
                );
              })}
        </div>
      </div>

      {/* ── Main Area ─────────────────────────────────────────────────────── */}
      <div className="flex-1 flex flex-col min-w-0">

        {/* Chart + Order Panel */}
        <div className="flex flex-col xl:flex-row flex-1 min-h-[55vh] border-b border-border">

          {/* Chart Area */}
          <div className="flex-1 flex flex-col bg-background min-w-0">

            {/* Chart Header */}
            <div className="px-4 py-3 flex items-center justify-between border-b border-border shrink-0 gap-3">
              <div className="flex items-center gap-3 min-w-0 flex-wrap">
                <h2 className="text-xl font-bold shrink-0">{activeSymbol}</h2>

                {livePrice ? (
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`font-mono text-lg font-semibold transition-colors duration-300 ${
                        flash === "up" ? "text-success" : flash === "down" ? "text-destructive" : ""
                      }`}
                    >
                      {fmt(livePrice.bid)}
                    </span>
                    <span
                      className={`text-xs font-medium px-2 py-0.5 rounded shrink-0 ${
                        livePrice.changePct >= 0
                          ? "bg-success/20 text-success"
                          : "bg-destructive/20 text-destructive"
                      }`}
                    >
                      {livePrice.changePct >= 0 ? "+" : ""}{livePrice.changePct.toFixed(3)}%
                    </span>

                    {/* OHLC readout from last candle */}
                    {candles && candles.length > 0 && (() => {
                      const last = candles[candles.length - 1];
                      return (
                        <div className="hidden sm:flex items-center gap-3 text-xs text-muted-foreground font-mono">
                          <span>O <span className="text-foreground">{fmt(last.open)}</span></span>
                          <span>H <span className="text-success">{fmt(last.high)}</span></span>
                          <span>L <span className="text-destructive">{fmt(last.low)}</span></span>
                          <span>C <span className="text-foreground">{fmt(livePrice.bid)}</span></span>
                        </div>
                      );
                    })()}
                  </div>
                ) : (
                  <Skeleton className="h-6 w-32" />
                )}
              </div>

              {/* Timeframe selector */}
              <div className="flex bg-muted rounded-md p-1 shrink-0">
                {TIMEFRAMES.map((tf) => (
                  <button
                    key={tf}
                    onClick={() => setTimeframe(tf)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors ${
                      timeframe === tf
                        ? "bg-background text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {tf}
                  </button>
                ))}
              </div>
            </div>

            {/* Candlestick Chart */}
            <div className="flex-1 relative min-h-[300px]">
              {candlesLoading || !candles?.length ? (
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="flex flex-col items-center gap-3 text-muted-foreground">
                    <div className="flex gap-1 items-end h-8">
                      {[40, 65, 30, 80, 55, 70, 45, 90, 60, 35].map((h, i) => (
                        <div
                          key={i}
                          className="w-2 rounded-sm animate-pulse"
                          style={{
                            height: `${h}%`,
                            backgroundColor:
                              i % 3 === 0 ? "rgba(0,200,83,0.4)" : "rgba(255,23,68,0.4)",
                            animationDelay: `${i * 80}ms`,
                          }}
                        />
                      ))}
                    </div>
                    <span className="text-sm">Loading chart…</span>
                  </div>
                </div>
              ) : (
                <CandlestickChart
                  candles={candles}
                  livePrice={livePrice?.bid ?? null}
                  symbol={activeSymbol}
                  sl={sl ? parseFloat(sl) : null}
                  tp={tp ? parseFloat(tp) : null}
                  onSlChange={(p) => setSl(fmt(p))}
                  onTpChange={(p) => setTp(fmt(p))}
                />
              )}
            </div>
          </div>

          {/* ── Order Panel ───────────────────────────────────────────────── */}
          <div className="w-full xl:w-80 flex-shrink-0 border-l border-border bg-card flex flex-col">
            <div className="p-4 border-b border-border">
              <h3 className="font-semibold text-lg">New Order · {activeSymbol}</h3>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">

              {/* Bid / Ask — these ARE the trade buttons */}
              {livePrice ? (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() => handleOpenTrade("sell")}
                    disabled={openTrade.isPending || !livePrice}
                    className="bg-destructive/10 border border-destructive/30 hover:bg-destructive hover:border-destructive active:scale-95 p-3 rounded-lg flex flex-col items-center transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed group"
                  >
                    <span className="text-xs text-muted-foreground group-hover:text-destructive-foreground uppercase mb-1 tracking-wide font-semibold transition-colors">Sell</span>
                    <span className={`text-base font-mono font-bold text-destructive group-hover:text-destructive-foreground transition-colors ${flash === "down" ? "opacity-50" : ""}`}>
                      {fmt(livePrice.bid)}
                    </span>
                  </button>
                  <button
                    onClick={() => handleOpenTrade("buy")}
                    disabled={openTrade.isPending || !livePrice}
                    className="bg-success/10 border border-success/30 hover:bg-success hover:border-success active:scale-95 p-3 rounded-lg flex flex-col items-center transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed group"
                  >
                    <span className="text-xs text-muted-foreground group-hover:text-success-foreground uppercase mb-1 tracking-wide font-semibold transition-colors">Buy</span>
                    <span className={`text-base font-mono font-bold text-success group-hover:text-success-foreground transition-colors ${flash === "up" ? "opacity-50" : ""}`}>
                      {fmt(livePrice.ask)}
                    </span>
                  </button>
                </div>
              ) : (
                <Skeleton className="h-16 w-full rounded-lg" />
              )}

              {/* Spread */}
              {livePrice && (
                <div className="text-center text-xs text-muted-foreground">
                  Spread:{" "}
                  <span className="font-mono text-foreground">
                    {livePrice.spread.toFixed(dp(livePrice.bid))}
                  </span>
                </div>
              )}

              {/* Volume */}
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                  Volume (Lots)
                </Label>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline" size="icon" className="h-9 w-9 shrink-0"
                    onClick={() => setLots(Math.max(0.01, parseFloat(lots) - 0.01).toFixed(2))}
                  >−</Button>
                  <Input
                    type="number" step="0.01" value={lots}
                    onChange={(e) => setLots(e.target.value)}
                    className="text-center font-mono"
                  />
                  <Button
                    variant="outline" size="icon" className="h-9 w-9 shrink-0"
                    onClick={() => setLots((parseFloat(lots) + 0.01).toFixed(2))}
                  >+</Button>
                </div>
              </div>

              {/* Stop Loss */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                    Stop Loss
                  </Label>
                  {sl && (
                    <button onClick={() => setSl("")} className="text-xs text-muted-foreground hover:text-foreground">
                      Clear
                    </button>
                  )}
                </div>
                <Input
                  type="number" step="any"
                  placeholder={livePrice ? `e.g. ${fmt(livePrice.bid - quickOffsets[1])}` : "Price"}
                  value={sl}
                  onChange={(e) => setSl(e.target.value)}
                  className="font-mono text-destructive placeholder:text-muted-foreground/50"
                />
                {livePrice && (
                  <div className="flex gap-1 flex-wrap">
                    {quickOffsets.map((offset) => (
                      <div key={offset} className="flex gap-1">
                        <button
                          onClick={() => setSl(fmt(livePrice.bid - offset))}
                          className="text-xs px-2 py-1 rounded bg-destructive/10 text-destructive hover:bg-destructive/20 transition-colors font-mono"
                        >
                          −{offset}
                        </button>
                        <button
                          onClick={() => setSl(fmt(livePrice.ask + offset))}
                          className="text-xs px-2 py-1 rounded bg-destructive/10 text-destructive hover:bg-destructive/20 transition-colors font-mono"
                        >
                          +{offset}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Take Profit */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
                    Take Profit
                  </Label>
                  {tp && (
                    <button onClick={() => setTp("")} className="text-xs text-muted-foreground hover:text-foreground">
                      Clear
                    </button>
                  )}
                </div>
                <Input
                  type="number" step="any"
                  placeholder={livePrice ? `e.g. ${fmt(livePrice.ask + quickOffsets[1])}` : "Price"}
                  value={tp}
                  onChange={(e) => setTp(e.target.value)}
                  className="font-mono text-success placeholder:text-muted-foreground/50"
                />
                {livePrice && (
                  <div className="flex gap-1 flex-wrap">
                    {quickOffsets.map((offset) => (
                      <div key={offset} className="flex gap-1">
                        <button
                          onClick={() => setTp(fmt(livePrice.bid - offset))}
                          className="text-xs px-2 py-1 rounded bg-success/10 text-success hover:bg-success/20 transition-colors font-mono"
                        >
                          −{offset}
                        </button>
                        <button
                          onClick={() => setTp(fmt(livePrice.ask + offset))}
                          className="text-xs px-2 py-1 rounded bg-success/10 text-success hover:bg-success/20 transition-colors font-mono"
                        >
                          +{offset}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Risk / Reward panel OR margin info */}
              {rr ? (
                <div className="rounded-lg border border-border overflow-hidden">
                  <div className="bg-muted/50 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Risk / Reward Preview
                  </div>
                  <div className="divide-y divide-border">
                    {(["buy", "sell"] as const).map((side) => {
                      const side$ = rr[side];
                      return (
                        <div key={side} className={`p-3 space-y-1.5 ${!side$ ? "opacity-40" : ""}`}>
                          <div className="flex items-center justify-between">
                            <span className={`text-xs font-semibold ${side === "buy" ? "text-success" : "text-destructive"}`}>
                              {side.toUpperCase()}
                            </span>
                            {side$ ? (
                              <span className={`text-xs font-bold px-2 py-0.5 rounded font-mono ${
                                side$.ratio >= 2 ? "bg-success/20 text-success"
                                : side$.ratio >= 1 ? "bg-yellow-500/20 text-yellow-400"
                                : "bg-destructive/20 text-destructive"
                              }`}>
                                R:R {side$.ratio}
                              </span>
                            ) : (
                              <span className="text-xs text-muted-foreground italic">Invalid levels</span>
                            )}
                          </div>
                          {side$ && (
                            <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                              <div className="bg-destructive/10 rounded p-2 text-center">
                                <div className="text-muted-foreground mb-0.5">Risk</div>
                                <div className="text-destructive font-bold">−${side$.risk$}</div>
                              </div>
                              <div className="bg-success/10 rounded p-2 text-center">
                                <div className="text-muted-foreground mb-0.5">Reward</div>
                                <div className="text-success font-bold">+${side$.reward$}</div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : livePrice ? (
                <div className="text-xs text-muted-foreground space-y-1.5 bg-muted/50 rounded-lg p-3">
                  <div className="flex justify-between">
                    <span>Est. margin</span>
                    <span className="font-mono text-foreground">
                      ${((livePrice.bid * parseFloat(lots || "0") * contractSize) / 500).toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Contract size</span>
                    <span className="font-mono text-foreground">
                      {activeSymbol === "XAUUSD" || activeSymbol === "XAGUSD" ? "100 oz"
                        : activeSymbol === "BTCUSD" ? "1 BTC"
                        : "100,000"}
                    </span>
                  </div>
                  <p className="text-muted-foreground/60 pt-1 border-t border-border">
                    Set SL &amp; TP above to see risk/reward preview.
                  </p>
                </div>
              ) : null}

            </div>

          </div>
        </div>

        {/* ── Open Positions Table ───────────────────────────────────────── */}
        <div className="bg-card flex flex-col" style={{ minHeight: "180px", maxHeight: "260px" }}>
          <div className="px-4 py-2.5 border-b border-border flex items-center justify-between shrink-0">
            <span className="font-semibold text-sm uppercase tracking-wider text-muted-foreground">
              Open Positions
            </span>
            {trades && trades.length > 0 && (
              <span className="text-xs text-muted-foreground bg-muted px-2 py-0.5 rounded-full">
                {trades.length} open
              </span>
            )}
          </div>
          <div className="flex-1 overflow-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs text-muted-foreground sticky top-0 bg-card border-b border-border">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Symbol</th>
                  <th className="px-4 py-2.5 font-medium">Type</th>
                  <th className="px-4 py-2.5 font-medium">Lots</th>
                  <th className="px-4 py-2.5 font-medium">Open</th>
                  <th className="px-4 py-2.5 font-medium hidden sm:table-cell">SL / TP</th>
                  <th className="px-4 py-2.5 font-medium">Current</th>
                  <th className="px-4 py-2.5 font-medium text-right">P&L</th>
                  <th className="px-4 py-2.5 font-medium w-10" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {tradesLoading ? (
                  <tr>
                    <td colSpan={8} className="p-4 text-center text-muted-foreground">
                      Loading positions…
                    </td>
                  </tr>
                ) : !trades?.length ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-muted-foreground">
                      No open positions — place a trade above
                    </td>
                  </tr>
                ) : (
                  trades.map((trade) => {
                    const wsPrice      = prices[trade.symbol];
                    const currentPrice = wsPrice?.bid ?? trade.currentPrice ?? null;
                    const cs           = trade.symbol === "XAUUSD" ? 100 : trade.symbol === "BTCUSD" ? 1 : 100000;
                    const livePnl      = currentPrice != null
                      ? +((trade.type === "buy"
                              ? currentPrice - trade.openPrice
                              : trade.openPrice - currentPrice
                          ) * trade.lots * cs
                        ).toFixed(2)
                      : trade.pnl;

                    return (
                      <tr key={trade.id} className="hover:bg-muted/40 transition-colors group">
                        <td className="px-4 py-2.5 font-bold text-xs">{trade.symbol}</td>
                        <td className="px-4 py-2.5">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                            trade.type === "buy"
                              ? "bg-success/20 text-success"
                              : "bg-destructive/20 text-destructive"
                          }`}>
                            {trade.type}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-xs">{trade.lots.toFixed(2)}</td>
                        <td className="px-4 py-2.5 font-mono text-xs">{fmt(trade.openPrice)}</td>
                        <td className="px-4 py-2.5 font-mono text-xs hidden sm:table-cell">
                          {trade.stopLoss != null ? (
                            <span className="text-destructive">{fmt(trade.stopLoss)}</span>
                          ) : "—"}
                          {" / "}
                          {trade.takeProfit != null ? (
                            <span className="text-success">{fmt(trade.takeProfit)}</span>
                          ) : "—"}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-xs">
                          {currentPrice != null ? fmt(currentPrice) : "—"}
                        </td>
                        <td
                          className={`px-4 py-2.5 font-mono font-bold text-right text-xs transition-colors ${
                            livePnl > 0 ? "text-success"
                            : livePnl < 0 ? "text-destructive"
                            : "text-muted-foreground"
                          }`}
                        >
                          {livePnl > 0 ? "+" : ""}{livePnl.toFixed(2)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-destructive/10 text-destructive border border-destructive/30 text-[11px] font-semibold hover:bg-destructive/20 disabled:opacity-40 transition-colors"
                            onClick={() => handleCloseTrade(trade.id)}
                            disabled={closeTrade.isPending}
                          >
                            <X className="h-3 w-3" />
                            Close
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

      </div>
    </div>
  );
}
