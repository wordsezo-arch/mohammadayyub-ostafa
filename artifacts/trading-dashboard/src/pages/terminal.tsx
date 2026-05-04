import { useState, useMemo, useRef, useEffect } from "react";
import {
  useGetCandles, getGetCandlesQueryKey,
  useGetTrades, getGetTradesQueryKey,
  useOpenTrade, useCloseTrade,
} from "@workspace/api-client-react";
import { useMarketWs } from "@/hooks/use-market-ws";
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

export default function Terminal() {
  const [activeSymbol, setActiveSymbol] = useState("XAUUSD");
  const [timeframe, setTimeframe]       = useState<Timeframe>("M15");
  const [lots, setLots]                 = useState("0.1");
  const [sl, setSl]                     = useState("");
  const [tp, setTp]                     = useState("");

  const queryClient = useQueryClient();
  const { toast }   = useToast();

  // ── WebSocket: real-time prices ─────────────────────────────────────────
  const { watchlist, prices, connected } = useMarketWs();
  const livePrice = prices[activeSymbol] ?? null;

  // isUp: tick-to-tick comparison from WebSocket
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

  // ── HTTP: OHLCV candles ─────────────────────────────────────────────────
  const { data: candles, isLoading: candlesLoading } = useGetCandles(
    activeSymbol,
    { timeframe, limit: 120 },
    { query: { queryKey: getGetCandlesQueryKey(activeSymbol, { timeframe }), refetchInterval: 60000 } }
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
          toast({ title: "Trade Opened", description: `${type.toUpperCase()} ${activeSymbol} opened${slN ? ` · SL ${slN}` : ""}${tpN ? ` · TP ${tpN}` : ""}` });
          queryClient.invalidateQueries({ queryKey: getGetTradesQueryKey() });
        },
        onError: (err: any) => {
          toast({ title: "Failed to open trade", description: err?.message ?? "Unknown error", variant: "destructive" });
        },
      }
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
      }
    );
  };

  // Stable ordered watchlist
  const ORDER = ["XAUUSD", "EURUSD", "GBPUSD", "USDJPY", "BTCUSD", "XAGUSD"];
  const orderedWatchlist = useMemo(
    () => ORDER.map((s) => watchlist.find((w) => w.symbol === s)).filter(Boolean) as typeof watchlist,
    [watchlist]
  );

  const decimals = (bid: number) => bid > 100 ? 2 : 5;

  // ── Contract size per symbol ────────────────────────────────────────────
  const contractSize = useMemo(() => {
    if (activeSymbol === "BTCUSD") return 1;
    if (activeSymbol === "XAUUSD" || activeSymbol === "XAGUSD") return 100;
    return 100000;
  }, [activeSymbol]);

  // ── Quick-set offsets per symbol (absolute price units) ─────────────────
  const quickOffsets = useMemo(() => {
    if (activeSymbol === "XAUUSD") return [5, 10, 20];
    if (activeSymbol === "XAGUSD") return [0.1, 0.25, 0.5];
    if (activeSymbol === "USDJPY") return [0.1, 0.25, 0.5];
    if (activeSymbol === "BTCUSD") return [100, 250, 500];
    return [0.0005, 0.001, 0.002];
  }, [activeSymbol]);

  // ── Risk/Reward calculator ───────────────────────────────────────────────
  const rr = useMemo(() => {
    const lotsN  = parseFloat(lots  || "0");
    const slN    = parseFloat(sl    || "0");
    const tpN    = parseFloat(tp    || "0");
    const entry  = livePrice?.ask ?? livePrice?.bid ?? 0;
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
            ? Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-14 w-full rounded-md" />)
            : orderedWatchlist.map((item) => {
                const up = item.bid > item.prev;
                const dn = item.bid < item.prev;
                return (
                  <button
                    key={item.symbol}
                    onClick={() => setActiveSymbol(item.symbol)}
                    className={`w-full text-left p-3 rounded-md transition-colors flex items-center justify-between ${
                      activeSymbol === item.symbol ? "bg-accent text-accent-foreground" : "hover:bg-muted"
                    }`}
                  >
                    <div>
                      <div className="font-bold text-sm">{item.symbol}</div>
                      <div className="text-xs text-muted-foreground">{item.name}</div>
                    </div>
                    <div className="text-right">
                      <div className={`font-mono font-medium text-sm transition-colors duration-300 ${
                        up ? "text-success" : dn ? "text-destructive" : ""
                      }`}>
                        {item.bid.toFixed(decimals(item.bid))}
                      </div>
                      <div className={`text-xs flex items-center justify-end gap-0.5 ${
                        item.trending === "up"   ? "text-success"
                        : item.trending === "down" ? "text-destructive"
                        : "text-muted-foreground"
                      }`}>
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
            <div className="px-4 py-3 flex items-center justify-between border-b border-border shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <h2 className="text-xl font-bold shrink-0">{activeSymbol}</h2>
                {livePrice ? (
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`font-mono text-lg font-semibold transition-colors duration-300 ${
                      flash === "up" ? "text-success" : flash === "down" ? "text-destructive" : ""
                    }`}>
                      {livePrice.bid.toFixed(decimals(livePrice.bid))}
                    </span>
                    <span className={`text-xs font-medium px-2 py-0.5 rounded shrink-0 ${
                      livePrice.changePct >= 0 ? "bg-success/20 text-success" : "bg-destructive/20 text-destructive"
                    }`}>
                      {livePrice.changePct >= 0 ? "+" : ""}{livePrice.changePct.toFixed(3)}%
                    </span>
                    {/* OHLC readout from last candle */}
                    {candles && candles.length > 0 && (() => {
                      const last = candles[candles.length - 1];
                      return (
                        <div className="hidden sm:flex items-center gap-3 text-xs text-muted-foreground font-mono">
                          <span>O <span className="text-foreground">{last.open.toFixed(2)}</span></span>
                          <span>H <span className="text-success">{last.high.toFixed(2)}</span></span>
                          <span>L <span className="text-destructive">{last.low.toFixed(2)}</span></span>
                          <span>C <span className="text-foreground">{livePrice.bid.toFixed(2)}</span></span>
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
                            backgroundColor: i % 3 === 0 ? "rgba(0,200,83,0.4)" : "rgba(255,23,68,0.4)",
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
                  onSlChange={(p) => setSl(p.toString())}
                  onTpChange={(p) => setTp(p.toString())}
                />
              )}
            </div>
          </div>

          {/* Order Panel */}
          <div className="w-full xl:w-80 flex-shrink-0 border-l border-border bg-card flex flex-col">
            <div className="p-4 border-b border-border">
              <h3 className="font-semibold text-lg">New Order</h3>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">

              {/* Bid / Ask prices */}
              {livePrice ? (
                <div className="grid grid-cols-2 gap-2">
                  <div className="bg-destructive/10 border border-destructive/30 p-3 rounded-lg flex flex-col items-center">
                    <span className="text-xs text-muted-foreground uppercase mb-1 tracking-wide">Sell</span>
                    <span className={`text-base font-mono font-bold text-destructive transition-opacity duration-300 ${flash === "down" ? "opacity-50" : ""}`}>
                      {livePrice.bid.toFixed(decimals(livePrice.bid))}
                    </span>
                  </div>
                  <div className="bg-success/10 border border-success/30 p-3 rounded-lg flex flex-col items-center">
                    <span className="text-xs text-muted-foreground uppercase mb-1 tracking-wide">Buy</span>
                    <span className={`text-base font-mono font-bold text-success transition-opacity duration-300 ${flash === "up" ? "opacity-50" : ""}`}>
                      {livePrice.ask.toFixed(decimals(livePrice.ask))}
                    </span>
                  </div>
                </div>
              ) : (
                <Skeleton className="h-16 w-full rounded-lg" />
              )}

              {/* Spread */}
              {livePrice && (
                <div className="text-center text-xs text-muted-foreground">
                  Spread: <span className="font-mono text-foreground">{livePrice.spread.toFixed(decimals(livePrice.bid))}</span>
                </div>
              )}

              {/* Volume */}
              <div className="space-y-1.5">
                <Label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Volume (Lots)</Label>
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="icon" className="h-9 w-9 shrink-0"
                    onClick={() => setLots(Math.max(0.01, parseFloat(lots) - 0.01).toFixed(2))}>−</Button>
                  <Input
                    type="number" step="0.01" value={lots}
                    onChange={(e) => setLots(e.target.value)}
                    className="text-center font-mono"
                  />
                  <Button variant="outline" size="icon" className="h-9 w-9 shrink-0"
                    onClick={() => setLots((parseFloat(lots) + 0.01).toFixed(2))}>+</Button>
                </div>
              </div>

              {/* Stop Loss */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Stop Loss</Label>
                  {sl && (
                    <button onClick={() => setSl("")} className="text-xs text-muted-foreground hover:text-foreground">Clear</button>
                  )}
                </div>
                <Input
                  type="number"
                  step="any"
                  placeholder={livePrice ? `e.g. ${(livePrice.bid - quickOffsets[1]).toFixed(decimals(livePrice.bid))}` : "Price"}
                  value={sl}
                  onChange={(e) => setSl(e.target.value)}
                  className="font-mono text-destructive placeholder:text-muted-foreground/50"
                />
                {/* Quick-set SL */}
                {livePrice && (
                  <div className="flex gap-1 flex-wrap">
                    {quickOffsets.map((offset) => (
                      <div key={offset} className="flex gap-1">
                        <button
                          onClick={() => setSl((livePrice.bid - offset).toFixed(decimals(livePrice.bid)))}
                          className="text-xs px-2 py-1 rounded bg-destructive/10 text-destructive hover:bg-destructive/20 transition-colors font-mono"
                        >
                          −{offset}
                        </button>
                        <button
                          onClick={() => setSl((livePrice.ask + offset).toFixed(decimals(livePrice.ask)))}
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
                  <Label className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Take Profit</Label>
                  {tp && (
                    <button onClick={() => setTp("")} className="text-xs text-muted-foreground hover:text-foreground">Clear</button>
                  )}
                </div>
                <Input
                  type="number"
                  step="any"
                  placeholder={livePrice ? `e.g. ${(livePrice.ask + quickOffsets[1]).toFixed(decimals(livePrice.ask))}` : "Price"}
                  value={tp}
                  onChange={(e) => setTp(e.target.value)}
                  className="font-mono text-success placeholder:text-muted-foreground/50"
                />
                {/* Quick-set TP */}
                {livePrice && (
                  <div className="flex gap-1 flex-wrap">
                    {quickOffsets.map((offset) => (
                      <div key={offset} className="flex gap-1">
                        <button
                          onClick={() => setTp((livePrice.bid - offset).toFixed(decimals(livePrice.bid)))}
                          className="text-xs px-2 py-1 rounded bg-success/10 text-success hover:bg-success/20 transition-colors font-mono"
                        >
                          −{offset}
                        </button>
                        <button
                          onClick={() => setTp((livePrice.ask + offset).toFixed(decimals(livePrice.ask)))}
                          className="text-xs px-2 py-1 rounded bg-success/10 text-success hover:bg-success/20 transition-colors font-mono"
                        >
                          +{offset}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Risk / Reward panel */}
              {rr ? (
                <div className="rounded-lg border border-border overflow-hidden">
                  <div className="bg-muted/50 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Risk / Reward Preview
                  </div>
                  <div className="divide-y divide-border">
                    {/* BUY side */}
                    <div className={`p-3 space-y-1.5 ${!rr.buy ? "opacity-40" : ""}`}>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-success">BUY</span>
                        {rr.buy ? (
                          <span className={`text-xs font-bold px-2 py-0.5 rounded font-mono ${
                            rr.buy.ratio >= 2 ? "bg-success/20 text-success"
                            : rr.buy.ratio >= 1 ? "bg-yellow-500/20 text-yellow-400"
                            : "bg-destructive/20 text-destructive"
                          }`}>
                            R:R {rr.buy.ratio}
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground italic">Invalid levels</span>
                        )}
                      </div>
                      {rr.buy && (
                        <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                          <div className="bg-destructive/10 rounded p-2 text-center">
                            <div className="text-muted-foreground mb-0.5">Risk</div>
                            <div className="text-destructive font-bold">−${rr.buy.risk$}</div>
                          </div>
                          <div className="bg-success/10 rounded p-2 text-center">
                            <div className="text-muted-foreground mb-0.5">Reward</div>
                            <div className="text-success font-bold">+${rr.buy.reward$}</div>
                          </div>
                        </div>
                      )}
                    </div>
                    {/* SELL side */}
                    <div className={`p-3 space-y-1.5 ${!rr.sell ? "opacity-40" : ""}`}>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-destructive">SELL</span>
                        {rr.sell ? (
                          <span className={`text-xs font-bold px-2 py-0.5 rounded font-mono ${
                            rr.sell.ratio >= 2 ? "bg-success/20 text-success"
                            : rr.sell.ratio >= 1 ? "bg-yellow-500/20 text-yellow-400"
                            : "bg-destructive/20 text-destructive"
                          }`}>
                            R:R {rr.sell.ratio}
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground italic">Invalid levels</span>
                        )}
                      </div>
                      {rr.sell && (
                        <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                          <div className="bg-destructive/10 rounded p-2 text-center">
                            <div className="text-muted-foreground mb-0.5">Risk</div>
                            <div className="text-destructive font-bold">−${rr.sell.risk$}</div>
                          </div>
                          <div className="bg-success/10 rounded p-2 text-center">
                            <div className="text-muted-foreground mb-0.5">Reward</div>
                            <div className="text-success font-bold">+${rr.sell.reward$}</div>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                /* Margin info when no SL/TP set */
                livePrice && (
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
                          : activeSymbol === "BTCUSD" ? "1 BTC" : "100,000"}
                      </span>
                    </div>
                    <p className="text-muted-foreground/60 pt-1 border-t border-border">
                      Set SL &amp; TP above to see risk/reward preview.
                    </p>
                  </div>
                )
              )}

            </div>

            {/* SELL / BUY buttons — always visible at bottom */}
            <div className="p-4 border-t border-border grid grid-cols-2 gap-3">
              <Button
                className="bg-destructive hover:bg-destructive/90 text-destructive-foreground h-14 text-lg font-bold shadow-lg"
                onClick={() => handleOpenTrade("sell")}
                disabled={openTrade.isPending}
              >SELL</Button>
              <Button
                className="bg-success hover:bg-success/90 text-success-foreground h-14 text-lg font-bold shadow-lg"
                onClick={() => handleOpenTrade("buy")}
                disabled={openTrade.isPending}
              >BUY</Button>
            </div>
          </div>
        </div>

        {/* ── Open Positions Table ───────────────────────────────────────── */}
        <div className="flex-1 bg-card flex flex-col min-h-[220px]">
          <div className="px-4 py-3 border-b border-border font-semibold text-sm uppercase tracking-wider text-muted-foreground">
            Open Positions
          </div>
          <div className="flex-1 overflow-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs text-muted-foreground sticky top-0 bg-card border-b border-border">
                <tr>
                  <th className="px-4 py-3 font-medium">Symbol</th>
                  <th className="px-4 py-3 font-medium">Type</th>
                  <th className="px-4 py-3 font-medium">Volume</th>
                  <th className="px-4 py-3 font-medium">Open Price</th>
                  <th className="px-4 py-3 font-medium">Current Price</th>
                  <th className="px-4 py-3 font-medium text-right">P&L</th>
                  <th className="px-4 py-3 font-medium w-10" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {tradesLoading ? (
                  <tr><td colSpan={7} className="p-4 text-center text-muted-foreground">Loading positions…</td></tr>
                ) : !trades?.length ? (
                  <tr><td colSpan={7} className="p-8 text-center text-muted-foreground">No open positions</td></tr>
                ) : (
                  trades.map((trade) => {
                    const wsPrice       = prices[trade.symbol];
                    const currentPrice  = wsPrice?.bid ?? trade.currentPrice ?? null;
                    const contractSize  = trade.symbol === "XAUUSD" ? 100 : trade.symbol === "BTCUSD" ? 1 : 100000;
                    const livePnl       = currentPrice != null
                      ? +((trade.type === "buy"
                            ? currentPrice - trade.openPrice
                            : trade.openPrice - currentPrice) * trade.lots * contractSize).toFixed(2)
                      : trade.pnl;

                    return (
                      <tr key={trade.id} className="hover:bg-muted/50 transition-colors group">
                        <td className="px-4 py-3 font-bold">{trade.symbol}</td>
                        <td className="px-4 py-3">
                          <span className={`px-2 py-0.5 rounded text-xs font-medium uppercase ${
                            trade.type === "buy" ? "bg-success/20 text-success" : "bg-destructive/20 text-destructive"
                          }`}>
                            {trade.type}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono">{trade.lots.toFixed(2)}</td>
                        <td className="px-4 py-3 font-mono">{trade.openPrice.toFixed(2)}</td>
                        <td className="px-4 py-3 font-mono">
                          {currentPrice != null ? currentPrice.toFixed(2) : "—"}
                        </td>
                        <td className={`px-4 py-3 font-mono font-bold text-right transition-colors ${
                          livePnl > 0 ? "text-success" : livePnl < 0 ? "text-destructive" : "text-muted-foreground"
                        }`}>
                          {livePnl > 0 ? "+" : ""}{livePnl.toFixed(2)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Button
                            variant="ghost" size="icon"
                            className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10 opacity-0 group-hover:opacity-100 transition-opacity"
                            onClick={() => handleCloseTrade(trade.id)}
                            disabled={closeTrade.isPending}
                          >
                            <X className="h-4 w-4" />
                          </Button>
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
