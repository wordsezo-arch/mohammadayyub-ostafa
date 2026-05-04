import { useState, useMemo, useRef, useEffect } from "react";
import {
  useGetCandles, getGetCandlesQueryKey,
  useGetTrades, getGetTradesQueryKey,
  useOpenTrade, useCloseTrade,
} from "@workspace/api-client-react";
import { useMarketWs } from "@/hooks/use-market-ws";
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import { ArrowUp, ArrowDown, Minus, X, Wifi, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";

const TIMEFRAMES = ["M1", "M5", "M15", "H1"] as const;
type Timeframe = typeof TIMEFRAMES[number];

export default function Terminal() {
  const [activeSymbol, setActiveSymbol] = useState("XAUUSD");
  const [timeframe, setTimeframe] = useState<Timeframe>("M15");
  const [lots, setLots] = useState("0.1");

  const queryClient = useQueryClient();
  const { toast } = useToast();

  // ── WebSocket: real-time prices for ALL symbols ──────────────────────────
  const { watchlist, prices, connected } = useMarketWs();

  // Live price for the currently selected symbol (from WS)
  const livePrice = prices[activeSymbol] ?? null;

  // isUp: compare current bid vs previous tick bid, both from WS.
  // Fall back to true while we wait for the first two ticks.
  const isUp = livePrice ? livePrice.bid >= livePrice.prev : true;

  // Flash class: animate the bid price when it changes
  const prevBidRef = useRef<number | null>(null);
  const [flash, setFlash] = useState<"up" | "down" | null>(null);
  useEffect(() => {
    if (!livePrice) return;
    if (prevBidRef.current === null) {
      prevBidRef.current = livePrice.bid;
      return;
    }
    if (livePrice.bid !== prevBidRef.current) {
      setFlash(livePrice.bid > prevBidRef.current ? "up" : "down");
      prevBidRef.current = livePrice.bid;
      const t = setTimeout(() => setFlash(null), 400);
      return () => clearTimeout(t);
    }
  }, [livePrice]);

  // ── HTTP: candle data (refetch on symbol/timeframe change) ───────────────
  const { data: candles } = useGetCandles(
    activeSymbol,
    { timeframe, limit: 60 },
    { query: { queryKey: getGetCandlesQueryKey(activeSymbol, { timeframe }), refetchInterval: 10000 } }
  );

  // ── HTTP: open positions (poll every 2 s) ────────────────────────────────
  const { data: trades, isLoading: tradesLoading } = useGetTrades({
    query: { queryKey: getGetTradesQueryKey(), refetchInterval: 2000 },
  });

  const openTrade  = useOpenTrade();
  const closeTrade = useCloseTrade();

  const handleOpenTrade = (type: "buy" | "sell") => {
    openTrade.mutate(
      { data: { symbol: activeSymbol, type, lots: parseFloat(lots) } },
      {
        onSuccess: () => {
          toast({ title: "Trade Opened", description: `${type.toUpperCase()} ${activeSymbol} opened` });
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

  // Chart data derived from candle HTTP response
  const chartData = useMemo(() => {
    if (!candles) return [];
    return candles.map((c) => ({
      time:  new Date(c.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      price: c.close,
      open:  c.open,
      high:  c.high,
      low:   c.low,
    }));
  }, [candles]);

  const chartColor = isUp ? "hsl(var(--success))" : "hsl(var(--destructive))";

  // Watchlist: preserve insertion order from WS (first snapshot sets order)
  const orderedWatchlist = useMemo(() => {
    const ORDER = ["XAUUSD", "EURUSD", "GBPUSD", "USDJPY", "BTCUSD", "XAGUSD"];
    return ORDER.map((s) => watchlist.find((w) => w.symbol === s)).filter(Boolean) as typeof watchlist;
  }, [watchlist]);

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
                        {item.bid.toFixed(item.bid > 100 ? 2 : 5)}
                      </div>
                      <div className={`text-xs flex items-center justify-end gap-0.5 ${
                        item.trending === "up" ? "text-success" : item.trending === "down" ? "text-destructive" : "text-muted-foreground"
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
        <div className="flex flex-col xl:flex-row flex-1 min-h-[50vh] border-b border-border">

          {/* Chart */}
          <div className="flex-1 flex flex-col bg-background">
            <div className="p-4 flex items-center justify-between border-b border-border">
              <div className="flex items-center gap-3">
                <h2 className="text-xl font-bold">{activeSymbol}</h2>
                {livePrice ? (
                  <div className="flex items-center gap-2">
                    <span className={`font-mono text-lg transition-colors duration-300 ${
                      flash === "up" ? "text-success" : flash === "down" ? "text-destructive" : ""
                    }`}>
                      {livePrice.bid.toFixed(livePrice.bid > 100 ? 2 : 5)}
                    </span>
                    <span className={`text-xs font-medium px-2 py-0.5 rounded ${
                      livePrice.changePct >= 0 ? "bg-success/20 text-success" : "bg-destructive/20 text-destructive"
                    }`}>
                      {livePrice.changePct >= 0 ? "+" : ""}{livePrice.changePct.toFixed(3)}%
                    </span>
                  </div>
                ) : (
                  <Skeleton className="h-6 w-32" />
                )}
              </div>
              <div className="flex bg-muted rounded-md p-1">
                {TIMEFRAMES.map((tf) => (
                  <button
                    key={tf}
                    onClick={() => setTimeframe(tf)}
                    className={`px-3 py-1 text-xs font-medium rounded-sm transition-colors ${
                      timeframe === tf ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {tf}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 p-4 min-h-[300px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData}>
                  <defs>
                    <linearGradient id="colorPrice" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%"  stopColor={chartColor} stopOpacity={0.3} />
                      <stop offset="95%" stopColor={chartColor} stopOpacity={0}   />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                  <XAxis
                    dataKey="time"
                    stroke="hsl(var(--muted-foreground))"
                    fontSize={12}
                    tickLine={false}
                    axisLine={false}
                    minTickGap={30}
                  />
                  <YAxis
                    domain={["auto", "auto"]}
                    stroke="hsl(var(--muted-foreground))"
                    fontSize={12}
                    tickLine={false}
                    axisLine={false}
                    orientation="right"
                    tickFormatter={(v) => v.toFixed(2)}
                  />
                  <Tooltip
                    contentStyle={{ backgroundColor: "hsl(var(--card))", borderColor: "hsl(var(--border))", borderRadius: "0.5rem" }}
                    itemStyle={{ color: "hsl(var(--foreground))" }}
                    formatter={(v: number) => [v.toFixed(2), "Price"]}
                  />
                  <Area
                    type="monotone"
                    dataKey="price"
                    stroke={chartColor}
                    fillOpacity={1}
                    fill="url(#colorPrice)"
                    strokeWidth={2}
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Order Panel */}
          <div className="w-full xl:w-80 flex-shrink-0 border-l border-border bg-card flex flex-col p-4">
            <h3 className="font-semibold mb-4 text-lg">New Order</h3>

            {livePrice ? (
              <div className="grid grid-cols-2 gap-4 mb-6">
                <div className="bg-muted p-3 rounded-lg flex flex-col items-center">
                  <span className="text-xs text-muted-foreground uppercase mb-1">Sell</span>
                  <span className={`text-lg font-mono font-bold text-destructive transition-colors duration-300 ${flash === "down" ? "opacity-70" : ""}`}>
                    {livePrice.bid.toFixed(livePrice.bid > 100 ? 2 : 5)}
                  </span>
                </div>
                <div className="bg-muted p-3 rounded-lg flex flex-col items-center">
                  <span className="text-xs text-muted-foreground uppercase mb-1">Buy</span>
                  <span className={`text-lg font-mono font-bold text-success transition-colors duration-300 ${flash === "up" ? "opacity-70" : ""}`}>
                    {livePrice.ask.toFixed(livePrice.ask > 100 ? 2 : 5)}
                  </span>
                </div>
              </div>
            ) : (
              <Skeleton className="h-20 w-full mb-6 rounded-lg" />
            )}

            <div className="space-y-4 mb-6 flex-1">
              <div className="space-y-2">
                <Label>Volume (Lots)</Label>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline" size="icon"
                    onClick={() => setLots(Math.max(0.01, parseFloat(lots) - 0.01).toFixed(2))}
                  >-</Button>
                  <Input
                    type="number" step="0.01" value={lots}
                    onChange={(e) => setLots(e.target.value)}
                    className="text-center font-mono text-lg"
                  />
                  <Button
                    variant="outline" size="icon"
                    onClick={() => setLots((parseFloat(lots) + 0.01).toFixed(2))}
                  >+</Button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 mt-auto">
              <Button
                className="bg-destructive hover:bg-destructive/90 text-destructive-foreground h-14 text-lg font-bold"
                onClick={() => handleOpenTrade("sell")}
                disabled={openTrade.isPending}
              >SELL</Button>
              <Button
                className="bg-success hover:bg-success/90 text-success-foreground h-14 text-lg font-bold"
                onClick={() => handleOpenTrade("buy")}
                disabled={openTrade.isPending}
              >BUY</Button>
            </div>
          </div>
        </div>

        {/* ── Open Positions Table ───────────────────────────────────────── */}
        <div className="flex-1 bg-card flex flex-col min-h-[280px]">
          <div className="p-3 border-b border-border font-semibold text-sm uppercase tracking-wider text-muted-foreground">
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
                  <tr>
                    <td colSpan={7} className="p-4 text-center text-muted-foreground">Loading positions…</td>
                  </tr>
                ) : !trades?.length ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-muted-foreground">No open positions</td>
                  </tr>
                ) : (
                  trades.map((trade) => {
                    // Use live WS price for current price & real-time P&L
                    const wsPrice = prices[trade.symbol];
                    const currentPrice = wsPrice?.bid ?? trade.currentPrice ?? null;
                    const contractSize = trade.symbol === "XAUUSD" ? 100 : trade.symbol === "BTCUSD" ? 1 : 100000;
                    const livePnl = currentPrice != null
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
