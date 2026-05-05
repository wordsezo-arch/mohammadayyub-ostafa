import { useState, useMemo, useRef, useEffect } from "react";
import {
  useGetTrades, getGetTradesQueryKey,
  useOpenTrade, useCloseTrade,
  useGetWallet, getGetWalletQueryKey,
  useModifyTradeSLTP,
  type Trade,
} from "@workspace/api-client-react";
import { useTradingContext } from "@/contexts/trading-context";
import { TradingViewChart, type PositionLine } from "@/components/tradingview-chart";
import { ArrowUp, ArrowDown, Minus, X, Wifi, WifiOff, Trash2, Pencil } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";

/** Decimal places for a given price level */
const dp  = (price: number) => (price > 100 ? 2 : 5);
const fmt = (price: number) => price.toFixed(dp(price));

/**
 * Smooth animated number — counts from its previous value to `target`
 * over `durationMs` ms using a cubic ease-out curve.  Returns `null`
 * until the first valid target is received.
 */
function useAnimatedNumber(target: number | null, precision: number, durationMs = 300): number | null {
  const [display, setDisplay]   = useState<number | null>(target);
  const rafRef    = useRef<number>(0);
  const fromRef   = useRef<number>(target ?? 0);
  const targetRef = useRef<number>(target ?? 0);

  useEffect(() => {
    if (target === null) return;

    // First value — snap immediately, no animation
    if (display === null) {
      fromRef.current   = target;
      targetRef.current = target;
      setDisplay(target);
      return;
    }

    targetRef.current = target;
    const from  = fromRef.current;
    const t0    = performance.now();

    cancelAnimationFrame(rafRef.current);

    const tick = (now: number) => {
      const p    = Math.min(1, (now - t0) / durationMs);
      const ease = 1 - (1 - p) ** 3;                      // cubic ease-out
      const val  = from + (targetRef.current - from) * ease;
      fromRef.current = val;
      setDisplay(+(val.toFixed(precision)));
      if (p < 1) rafRef.current = requestAnimationFrame(tick);
      else        fromRef.current = targetRef.current;
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  return display;
}

/** Format a USD P&L value: +$42.58 / -$12.34 / $0.00 */
const fmtPnl = (v: number) =>
  `${v > 0 ? "+" : v < 0 ? "-" : ""}$${Math.abs(v).toFixed(2)}`;

// Watchlist display order — must match SYMBOLS in api-server/src/index.ts
const ORDER = ["XAUUSD", "BTCUSD", "EURUSD", "GBPUSD", "ETHUSD", "US30"];

/**
 * Contract size (units per 1 standard lot) — must match api-server/src/lib/prices.ts.
 * XAUUSD/XAGUSD: 100 oz/lot (industry standard) → 0.10 lot = $10 P&L per $1 move
 */
function contractSizeFor(symbol: string): number {
  if (symbol === "XAUUSD" || symbol === "XAGUSD") return 100;      // oz
  if (symbol === "BTCUSD" || symbol === "ETHUSD") return 1;        // coin
  if (symbol === "US30")                          return 1;        // index
  return 100_000;                                                   // forex
}

/** Reasonable SL/TP quick-set offsets per symbol */
function quickOffsetsFor(symbol: string): [number, number, number] {
  if (symbol === "XAUUSD")              return [5,    10,   20];
  if (symbol === "XAGUSD")              return [0.1,  0.25, 0.5];
  if (symbol === "BTCUSD")              return [100,  250,  500];
  if (symbol === "ETHUSD")              return [10,   25,   50];
  if (symbol === "US30")                return [50,   100,  200];
  if (symbol === "USDJPY")              return [0.1,  0.25, 0.5];
  return [0.0005, 0.001, 0.002];                                    // forex
}

export default function Terminal() {
  const { prices, watchlist, connected, activeSymbol, setActiveSymbol, offsets, commissionPerTrade } = useTradingContext();

  const [lots, setLots] = useState("0.1");
  const [sl,   setSl]   = useState("");
  const [tp,   setTp]   = useState("");

  const queryClient = useQueryClient();
  const { toast }   = useToast();
  const [, navigate] = useLocation();

  const { data: kycStatus } = useQuery<{ status: string }>({
    queryKey: ["kyc-status"],
    queryFn:  () => fetch("/api/kyc/status", { credentials: "include" }).then(r => r.json()),
    staleTime: 30_000,
  });

  const { data: adminCheck } = useQuery<{ isAdmin: boolean }>({
    queryKey: ["admin-check"],
    queryFn:  () => fetch("/api/admin/check", { credentials: "include" }).then(r => r.json()),
    staleTime: 60_000,
  });

  const livePrice = prices[activeSymbol] ?? null;

  // ── Chart-direct price ────────────────────────────────────────────────────
  // Received via TradingViewChart's onPriceTick — intercepted from the widget's
  // postMessage stream at the exact moment the chart renders a new tick.
  // This is the PRIMARY price source for Buy/Sell buttons (zero gap).
  // Falls back to the server WebSocket price when the widget hasn't ticked yet.
  const chartDirectPriceRef  = useRef<number | null>(null);
  const [chartDirectPrice, setChartDirectPrice] = useState<number | null>(null);
  const activeSymbolRef    = useRef(activeSymbol);
  activeSymbolRef.current  = activeSymbol;

  // If the TradingView widget stops sending postMessage ticks (common after
  // minutes of use — chart goes idle or TV WebSocket reconnects), the last
  // chartDirectPrice becomes stale while server WebSocket prices keep moving.
  // This timer resets chartDirectPrice after 3 s of silence so the WebSocket
  // price takes over automatically.
  const CHART_STALE_MS  = 3_000;
  const chartStaleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearChartStaleTimer = () => {
    if (chartStaleTimer.current) {
      clearTimeout(chartStaleTimer.current);
      chartStaleTimer.current = null;
    }
  };

  const handlePriceTick = useRef((sym: string, price: number) => {
    if (sym !== activeSymbolRef.current) return;
    chartDirectPriceRef.current = price;
    setChartDirectPrice(price);

    // Arm the staleness watchdog — resets itself on every tick
    clearChartStaleTimer();
    chartStaleTimer.current = setTimeout(() => {
      // No tick for CHART_STALE_MS → fall back to WebSocket price
      chartDirectPriceRef.current = null;
      setChartDirectPrice(null);
    }, CHART_STALE_MS);
  });

  // Clear chart-direct price and stale timer on symbol change or unmount
  useEffect(() => {
    chartDirectPriceRef.current = null;
    setChartDirectPrice(null);
    clearChartStaleTimer();
    return () => clearChartStaleTimer();
  }, [activeSymbol]);

  // ── Displayed prices ──────────────────────────────────────────────────────
  // Priority: chart-direct tick > server WebSocket raw price.
  // Admin offset nudges the mid-price; admin spread splits it into buy/sell.
  const currentOffset = offsets[activeSymbol] ?? 0;
  const spreadFull    = livePrice?.spread ?? 0;
  const spreadHalf    = spreadFull / 2;

  // Raw base price: chart widget tick (same instant the chart renders) or
  // server WebSocket price as fallback.
  const basePrice = chartDirectPrice ?? livePrice?.raw ?? livePrice?.bid ?? null;

  // Mid-price with admin offset applied
  const rawMid = basePrice != null
    ? +(basePrice + currentOffset).toFixed(dp(basePrice))
    : null;

  // Buy  = mid + half-spread (trader pays the ask)
  // Sell = mid - half-spread (trader receives the bid)
  const pricePrecision = rawMid != null ? dp(rawMid) : (livePrice?.bid != null ? dp(livePrice.bid) : 2);
  const rawBuyPrice  = rawMid != null ? +(rawMid + spreadHalf).toFixed(pricePrecision) : null;
  const rawSellPrice = rawMid != null ? +(rawMid - spreadHalf).toFixed(pricePrecision) : null;

  // Keep rawBid as the mid-price alias used by SL/TP helpers and R/R calc
  const rawBid = rawMid;

  // Smooth animation for the header mid-price only (cosmetic — not buttons).
  // Buy/Sell buttons snap instantly to the latest tick for zero visual gap.
  const animatedMid = useAnimatedNumber(rawMid, pricePrecision);

  // Flash animation on price tick
  const prevBidRef = useRef<number | null>(null);
  const [flash, setFlash] = useState<"up" | "down" | null>(null);
  useEffect(() => {
    if (rawBid == null) return undefined;
    if (prevBidRef.current === null) { prevBidRef.current = rawBid; return undefined; }
    if (rawBid !== prevBidRef.current) {
      setFlash(rawBid > prevBidRef.current ? "up" : "down");
      prevBidRef.current = rawBid;
      const t = setTimeout(() => setFlash(null), 400);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [rawBid]);

  // Reset SL/TP on symbol change
  useEffect(() => {
    setSl("");
    setTp("");
    prevBidRef.current = null;
    setFlash(null);
  }, [activeSymbol]);

  // ── HTTP: open positions ────────────────────────────────────────────────
  const { data: trades, isLoading: tradesLoading } = useGetTrades({
    query: { queryKey: getGetTradesQueryKey(), refetchInterval: 2000 },
  });

  // Wallet — used for the client-side insufficient-funds guard
  const { data: wallet } = useGetWallet({
    query: { queryKey: getGetWalletQueryKey(), refetchInterval: 5000 },
  });

  const openTrade    = useOpenTrade();
  const closeTrade   = useCloseTrade();
  const modifySltp   = useModifyTradeSLTP();

  // ── Edit SL/TP modal state ────────────────────────────────────────────────
  const [editTrade, setEditTrade] = useState<Trade | null>(null);
  const [editSl,    setEditSl]    = useState("");
  const [editTp,    setEditTp]    = useState("");

  const openEditModal = (trade: Trade) => {
    setEditTrade(trade);
    setEditSl(trade.stopLoss  != null ? String(trade.stopLoss)   : "");
    setEditTp(trade.takeProfit != null ? String(trade.takeProfit) : "");
  };

  const handleModifySltp = () => {
    if (!editTrade) return;
    const slVal = editSl.trim() !== "" ? parseFloat(editSl) : null;
    const tpVal = editTp.trim() !== "" ? parseFloat(editTp) : null;

    // ── Client-side SL/TP direction validation ────────────────────────────────
    const mid = rawBid ?? livePrice?.bid ?? null;
    if (mid != null) {
      if (slVal != null) {
        if (editTrade.type === "buy"  && slVal >= mid) {
          toast({ title: "Invalid SL/TP", description: `Stop Loss must be below current market price (${fmt(mid)}).`, variant: "destructive" });
          return;
        }
        if (editTrade.type === "sell" && slVal <= mid) {
          toast({ title: "Invalid SL/TP", description: `Stop Loss must be above current market price (${fmt(mid)}).`, variant: "destructive" });
          return;
        }
      }
      if (tpVal != null) {
        if (editTrade.type === "buy"  && tpVal <= mid) {
          toast({ title: "Invalid SL/TP", description: `Take Profit must be above current market price (${fmt(mid)}).`, variant: "destructive" });
          return;
        }
        if (editTrade.type === "sell" && tpVal >= mid) {
          toast({ title: "Invalid SL/TP", description: `Take Profit must be below current market price (${fmt(mid)}).`, variant: "destructive" });
          return;
        }
      }
    }

    const body: { stopLoss?: number | null; takeProfit?: number | null } = {
      stopLoss:   slVal,
      takeProfit: tpVal,
    };
    modifySltp.mutate(
      { id: editTrade.id, data: body },
      {
        onSuccess: () => {
          toast({ description: "SL/TP updated successfully." });
          setEditTrade(null);
          queryClient.invalidateQueries({ queryKey: getGetTradesQueryKey() });
        },
        onError: (err: unknown) => {
          const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error
            ?? "Failed to update SL/TP.";
          toast({ variant: "destructive", description: msg });
        },
      }
    );
  };

  /** Parse, round to 2 dp, and clamp to the allowed range [0.01 – 100] */
  const parseLots = (v: string) => Math.min(100, Math.max(0.01, +parseFloat(v || "0").toFixed(2)));

  // ── Client-side contract size (mirrors server lib/balance.ts) ────────────
  const clientContractSize = (sym: string): number => {
    if (sym === "BTCUSD" || sym === "ETHUSD") return 1;
    if (sym === "XAUUSD" || sym === "XAGUSD") return 100;
    if (sym === "US30")                       return 1;
    return 100_000;
  };

  const CLIENT_LEVERAGE = 500; // must match server LEVERAGE constant in lib/balance.ts

  // Required margin for the current lot-size at the live entry price
  const lotsForMargin  = parseLots(lots);
  const entryPriceEst  = rawBuyPrice ?? livePrice?.bid ?? 0;
  const requiredMargin = entryPriceEst > 0
    ? +((lotsForMargin * clientContractSize(activeSymbol) * entryPriceEst) / CLIENT_LEVERAGE).toFixed(2)
    : 0;

  // Total cost to open = commission + margin
  const totalTradeCost = +(commissionPerTrade + requiredMargin).toFixed(2);

  // Free margin from last wallet poll (equity − used margin)
  const freeMargin = wallet?.freeMargin ?? 0;

  // Funds check: free margin must cover commission + new margin
  const hasSufficientFunds = wallet != null && freeMargin >= totalTradeCost;

  const handleOpenTrade = (type: "buy" | "sell") => {
    // ── KYC gate — skipped for admin ─────────────────────────────────────────
    if (!adminCheck?.isAdmin && kycStatus && kycStatus.status !== "approved") {
      const msg =
        kycStatus.status === "pending"
          ? "Your KYC is under review. You can trade once approved (typically 24–48 hrs)."
          : "Identity verification required. Please complete KYC to start trading.";
      toast({ title: "KYC Required", description: msg, variant: "destructive" });
      navigate("/kyc");
      return;
    }

    // ── Client-side guard (server enforces this too, but fail fast in UI) ──
    if (!hasSufficientFunds) {
      toast({
        title: "Insufficient funds",
        description: "Please deposit money to open this position.",
        variant: "destructive",
      });
      return;
    }

    const lotsN = parseLots(lots);

    // ── Minimum lot size guard ────────────────────────────────────────────────
    if (lotsN < 0.10) {
      toast({
        title: "Lot size too small",
        description: "Minimum lot size is 0.10 to cover trading commissions.",
        variant: "destructive",
      });
      setLots("0.10");
      return;
    }

    const slN = sl ? parseFloat(sl) : undefined;
    const tpN = tp ? parseFloat(tp) : undefined;

    // ── Client-side SL/TP direction validation ────────────────────────────────
    const mid = rawBid ?? livePrice?.bid ?? null;
    if (mid != null) {
      if (slN != null) {
        if (type === "buy"  && slN >= mid) {
          toast({ title: "Invalid SL/TP", description: `Stop Loss must be below current market price (${fmt(mid)}).`, variant: "destructive" });
          return;
        }
        if (type === "sell" && slN <= mid) {
          toast({ title: "Invalid SL/TP", description: `Stop Loss must be above current market price (${fmt(mid)}).`, variant: "destructive" });
          return;
        }
      }
      if (tpN != null) {
        if (type === "buy"  && tpN <= mid) {
          toast({ title: "Invalid SL/TP", description: `Take Profit must be above current market price (${fmt(mid)}).`, variant: "destructive" });
          return;
        }
        if (type === "sell" && tpN >= mid) {
          toast({ title: "Invalid SL/TP", description: `Take Profit must be below current market price (${fmt(mid)}).`, variant: "destructive" });
          return;
        }
      }
    }
    // Keep the displayed value in sync with what was actually submitted
    setLots(lotsN.toFixed(2));
    openTrade.mutate(
      { data: { symbol: activeSymbol, type, lots: lotsN, stopLoss: slN, takeProfit: tpN } },
      {
        onSuccess: (newTrade) => {
          // ── Instant chart-line: write the new trade into the cache immediately
          // so positionLines recalculates before the background refetch completes.
          queryClient.setQueryData(
            getGetTradesQueryKey(),
            (prev: typeof newTrade[] | undefined) =>
              prev ? [newTrade, ...prev] : [newTrade],
          );
          // Background refetch to stay in sync
          queryClient.invalidateQueries({ queryKey: getGetTradesQueryKey() });
          toast({
            title: "Trade Opened",
            description: `${type.toUpperCase()} ${activeSymbol} @ ${fmt(newTrade.openPrice)}${slN ? ` · SL ${fmt(slN)}` : ""}${tpN ? ` · TP ${fmt(tpN)}` : ""}`,
          });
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

  const [closeAllPending, setCloseAllPending] = useState(false);

  const handleCloseAll = async () => {
    if (!trades?.length) return;
    setCloseAllPending(true);
    let closed = 0;
    let failed = 0;
    for (const trade of trades) {
      await new Promise<void>((resolve) => {
        closeTrade.mutate(
          { id: trade.id },
          {
            onSuccess: () => { closed++; resolve(); },
            onError:   () => { failed++; resolve(); },
          },
        );
      });
    }
    await queryClient.invalidateQueries({ queryKey: getGetTradesQueryKey() });
    setCloseAllPending(false);
    if (failed === 0) {
      toast({ title: "All Positions Closed", description: `${closed} trade${closed !== 1 ? "s" : ""} closed at market price.` });
    } else {
      toast({
        title: "Partial Close",
        description: `${closed} closed, ${failed} failed. Please retry the remaining positions.`,
        variant: "destructive",
      });
    }
  };

  // Stable ordered watchlist
  const orderedWatchlist = useMemo(
    () => ORDER.map((s) => watchlist.find((w) => w.symbol === s)).filter(Boolean) as typeof watchlist,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [watchlist],
  );

  const contractSize  = useMemo(() => contractSizeFor(activeSymbol),  [activeSymbol]);
  const quickOffsets  = useMemo(() => quickOffsetsFor(activeSymbol),  [activeSymbol]);

  // ── Risk/Reward calculator ───────────────────────────────────────────────
  const rr = useMemo(() => {
    const lotsN = Math.min(100, Math.max(0.01, +parseFloat(lots || "0").toFixed(2)));
    const slN   = parseFloat(sl   || "0");
    const tpN   = parseFloat(tp   || "0");
    const entry = rawBid ?? livePrice?.bid ?? 0;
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

  // ── Position lines for TradingView chart ─────────────────────────────────
  // Entry = solid, SL = dashed orange, TP = dashed blue
  const positionLines = useMemo<PositionLine[]>(() => {
    if (!trades?.length) return [];
    const lines: PositionLine[] = [];
    for (const trade of trades.filter((t) => t.symbol === activeSymbol)) {
      lines.push({
        price:     trade.openPrice,
        color:     trade.type === "buy" ? "#22c55e" : "#ef4444",
        label:     `${trade.type.toUpperCase()} ${trade.lots.toFixed(2)}L @ ${fmt(trade.openPrice)}`,
        lineStyle: 0,
        lineWidth: 2,
      });
      if (trade.stopLoss != null) {
        lines.push({ price: trade.stopLoss,   color: "#f97316", label: `SL @ ${fmt(trade.stopLoss)}`,   lineStyle: 2, lineWidth: 1 });
      }
      if (trade.takeProfit != null) {
        lines.push({ price: trade.takeProfit, color: "#3b82f6", label: `TP @ ${fmt(trade.takeProfit)}`, lineStyle: 2, lineWidth: 1 });
      }
    }
    return lines;
  }, [trades, activeSymbol]);

  return (
    <>
    <div className="flex flex-col lg:flex-row h-full">

      {/* ── Watchlist: horizontal strip on mobile, sidebar on desktop ──────── */}

      {/* MOBILE: compact horizontal scrollable strip */}
      <div className="lg:hidden flex-shrink-0 border-b border-border bg-card">
        <div className="flex items-center px-3 py-1.5 border-b border-border/50 gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Watchlist</span>
          <span title={connected ? "Live" : "Reconnecting…"} className="ml-auto">
            {connected
              ? <Wifi className="h-3 w-3 text-success" />
              : <WifiOff className="h-3 w-3 text-muted-foreground animate-pulse" />}
          </span>
        </div>
        <div className="flex overflow-x-auto gap-1.5 px-2 py-2 scrollbar-none">
          {orderedWatchlist.length === 0
            ? Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-20 flex-shrink-0 rounded-md" />
              ))
            : orderedWatchlist.map((item) => {
                const up = item.bid > item.prev;
                const dn = item.bid < item.prev;
                return (
                  <button
                    key={item.symbol}
                    onClick={() => setActiveSymbol(item.symbol)}
                    className={`flex-shrink-0 px-3 py-2 rounded-md text-left transition-colors min-w-[80px] ${
                      activeSymbol === item.symbol
                        ? "bg-accent ring-1 ring-primary/30"
                        : "bg-muted/40 hover:bg-muted"
                    }`}
                  >
                    <div className="font-bold text-xs">{item.symbol}</div>
                    <div className={`font-mono text-xs font-medium mt-0.5 ${
                      up ? "text-success" : dn ? "text-destructive" : ""
                    }`}>
                      {fmt(item.bid)}
                    </div>
                    <div className={`text-[10px] flex items-center gap-0.5 ${
                      item.trending === "up"   ? "text-success"
                      : item.trending === "down" ? "text-destructive"
                      : "text-muted-foreground"
                    }`}>
                      {item.trending === "up"   && <ArrowUp   className="h-2.5 w-2.5" />}
                      {item.trending === "down" && <ArrowDown className="h-2.5 w-2.5" />}
                      {item.trending === "flat" && <Minus     className="h-2.5 w-2.5" />}
                      {item.changePct > 0 ? "+" : ""}{item.changePct.toFixed(2)}%
                    </div>
                  </button>
                );
              })}
        </div>
      </div>

      {/* DESKTOP: full vertical sidebar */}
      <div className="hidden lg:flex w-72 flex-shrink-0 border-r border-border bg-card flex-col">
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
                      <div className={`font-mono font-medium text-sm transition-colors duration-300 ${
                        up ? "text-success" : dn ? "text-destructive" : ""
                      }`}>
                        {fmt(item.bid)}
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

            {/* Chart Header — symbol name + live bid + % change */}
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
                      {fmt(animatedMid ?? rawMid ?? livePrice.bid)}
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
                  </div>
                ) : (
                  <Skeleton className="h-6 w-32" />
                )}
              </div>

              <span className="text-xs text-muted-foreground hidden sm:inline shrink-0">
                Use the chart toolbar to add indicators &amp; drawing tools
              </span>
            </div>

            {/* TradingView Advanced Chart — OANDA:XAUUSD for gold */}
            <div className="flex-1 relative min-h-[400px]">
              <TradingViewChart
                symbol={activeSymbol}
                positionLines={positionLines}
                livePrice={rawBid ?? undefined}
                onPriceTick={handlePriceTick.current}
              />
            </div>
          </div>

          {/* ── Order Panel ───────────────────────────────────────────────── */}
          <div className="w-full xl:w-80 flex-shrink-0 border-l border-border bg-card flex flex-col">
            <div className="p-4 border-b border-border">
              <h3 className="font-semibold text-lg">New Order · {activeSymbol}</h3>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">

              {/* Sell / Buy — split by half-spread (Sell = mid − half, Buy = mid + half) */}
              {livePrice ? (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => handleOpenTrade("sell")}
                      disabled={openTrade.isPending || !livePrice || !hasSufficientFunds}
                      title={!hasSufficientFunds ? "Insufficient funds — please deposit first" : undefined}
                      className="bg-destructive/10 border border-destructive/30 hover:bg-destructive hover:border-destructive active:scale-95 p-3 rounded-lg flex flex-col items-center transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed group"
                    >
                      <span className="text-xs text-muted-foreground group-hover:text-destructive-foreground uppercase mb-1 tracking-wide font-semibold transition-colors">Sell</span>
                      <span className={`text-base font-mono font-bold text-destructive group-hover:text-destructive-foreground transition-colors ${flash === "down" ? "opacity-50" : ""}`}>
                        {fmt(rawSellPrice ?? livePrice.bid)}
                      </span>
                    </button>
                    <button
                      onClick={() => handleOpenTrade("buy")}
                      disabled={openTrade.isPending || !livePrice || !hasSufficientFunds}
                      title={!hasSufficientFunds ? "Insufficient funds — please deposit first" : undefined}
                      className="bg-success/10 border border-success/30 hover:bg-success hover:border-success active:scale-95 p-3 rounded-lg flex flex-col items-center transition-all duration-150 disabled:opacity-50 disabled:cursor-not-allowed group"
                    >
                      <span className="text-xs text-muted-foreground group-hover:text-success-foreground uppercase mb-1 tracking-wide font-semibold transition-colors">Buy</span>
                      <span className={`text-base font-mono font-bold text-success group-hover:text-success-foreground transition-colors ${flash === "up" ? "opacity-50" : ""}`}>
                        {fmt(rawBuyPrice ?? livePrice.bid)}
                      </span>
                    </button>
                  </div>

                  {/* Spread + Commission info row */}
                  <div className="flex items-center justify-between text-[10px] text-muted-foreground px-0.5">
                    <span>
                      Spread:{" "}
                      <span className="font-mono text-foreground">
                        {spreadFull > 0 ? fmt(spreadFull) : "—"}
                      </span>
                    </span>
                    <span>
                      Commission:{" "}
                      <span className={`font-mono ${commissionPerTrade > 0 ? "text-yellow-400" : "text-foreground"}`}>
                        {commissionPerTrade > 0 ? `$${commissionPerTrade.toFixed(2)}/trade` : "Free"}
                      </span>
                    </span>
                  </div>

                  {/* Margin row */}
                  <div className="rounded-md bg-muted/40 border border-border px-3 py-2 text-[11px] space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Required Margin <span className="opacity-60">(1:100)</span></span>
                      <span className="font-mono font-semibold text-foreground">
                        {requiredMargin > 0 ? `$${requiredMargin.toFixed(2)}` : "—"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground">Free Margin</span>
                      <span className={`font-mono font-semibold ${freeMargin < totalTradeCost ? "text-destructive" : "text-success"}`}>
                        ${freeMargin.toFixed(2)}
                      </span>
                    </div>
                    {wallet && wallet.marginLevel > 0 && (
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">Margin Level</span>
                        <span className={`font-mono font-semibold ${wallet.marginLevel <= 100 ? "text-destructive" : wallet.marginLevel <= 200 ? "text-yellow-400" : "text-success"}`}>
                          {wallet.marginLevel.toFixed(0)}%
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Insufficient margin warning */}
                  {wallet != null && !hasSufficientFunds && (
                    <div className="rounded-md bg-destructive/10 border border-destructive/30 px-3 py-2 text-[11px] text-destructive">
                      Insufficient funds. Need <span className="font-semibold">${totalTradeCost.toFixed(2)}</span> (margin + commission), free: <span className="font-semibold">${freeMargin.toFixed(2)}</span>. Please deposit.
                    </div>
                  )}
                </div>
              ) : (
                <Skeleton className="h-16 w-full rounded-lg" />
              )}

              {/* Lots */}
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground uppercase tracking-wider">Lot Size</Label>
                <Input
                  type="text" inputMode="decimal"
                  value={lots}
                  onChange={(e) => setLots(e.target.value.replace(/[^\d.]/g, ""))}
                  onBlur={(e) => {
                    const v = parseFloat(e.target.value);
                    if (isNaN(v) || v < 0.10) { setLots("0.10"); return; }
                    setLots(Math.min(100, +v.toFixed(2)).toString());
                  }}
                  className="font-mono"
                />
                <div className="flex gap-1">
                  {[0.1, 0.5, 1, 2].map((v) => (
                    <button
                      key={v}
                      onClick={() => setLots(String(v))}
                      className="flex-1 text-xs py-1 rounded border border-border hover:border-primary hover:text-primary transition-colors"
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>

              {/* Stop Loss */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs text-muted-foreground uppercase tracking-wider">Stop Loss</Label>
                  {sl && (
                    <button onClick={() => setSl("")} className="text-xs text-muted-foreground hover:text-destructive transition-colors">
                      Clear
                    </button>
                  )}
                </div>
                <Input
                  type="text" inputMode="decimal"
                  placeholder={livePrice ? `e.g. ${fmt((rawBid ?? livePrice.bid) - quickOffsets[1])}` : "Price"}
                  value={sl}
                  onChange={(e) => setSl(e.target.value.replace(/[^\d.]/g, ""))}
                  className="font-mono text-destructive placeholder:text-muted-foreground/50"
                />
                {livePrice && (
                  <div className="flex gap-1 flex-wrap">
                    {quickOffsets.map((offset) => (
                      <div key={offset} className="flex gap-1">
                        <button
                          onClick={() => setSl(fmt((rawBid ?? livePrice.bid) - offset))}
                          className="text-xs px-2 py-0.5 rounded border border-destructive/30 text-destructive hover:bg-destructive/10 transition-colors"
                        >
                          −{fmt(offset)}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Take Profit */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs text-muted-foreground uppercase tracking-wider">Take Profit</Label>
                  {tp && (
                    <button onClick={() => setTp("")} className="text-xs text-muted-foreground hover:text-success transition-colors">
                      Clear
                    </button>
                  )}
                </div>
                <Input
                  type="text" inputMode="decimal"
                  placeholder={livePrice ? `e.g. ${fmt((rawBid ?? livePrice.bid) + quickOffsets[1])}` : "Price"}
                  value={tp}
                  onChange={(e) => setTp(e.target.value.replace(/[^\d.]/g, ""))}
                  className="font-mono text-success placeholder:text-muted-foreground/50"
                />
                {livePrice && (
                  <div className="flex gap-1 flex-wrap">
                    {quickOffsets.map((offset) => (
                      <div key={offset} className="flex gap-1">
                        <button
                          onClick={() => setTp(fmt((rawBid ?? livePrice.bid) + offset))}
                          className="text-xs px-2 py-0.5 rounded border border-success/30 text-success hover:bg-success/10 transition-colors"
                        >
                          +{fmt(offset)}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Risk/Reward */}
              {rr ? (
                <div className="rounded-md border border-border divide-y divide-border text-xs">
                  {(["buy", "sell"] as const).map((side) => {
                    const c = rr[side];
                    if (!c) return null;
                    return (
                      <div key={side} className="px-3 py-2 space-y-1">
                        <p className={`font-bold uppercase tracking-wider ${side === "buy" ? "text-success" : "text-destructive"}`}>
                          {side} R/R
                        </p>
                        <div className="flex justify-between">
                          <span>Risk</span>
                          <span className="font-mono text-destructive">−${c.risk$}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Reward</span>
                          <span className="font-mono text-success">+${c.reward$}</span>
                        </div>
                        <div className="flex justify-between font-semibold">
                          <span>Ratio</span>
                          <span className="font-mono">1 : {c.ratio}</span>
                        </div>
                      </div>
                    );
                  })}
                  <div className="px-3 py-2 flex justify-between text-muted-foreground">
                    <span>Contract size</span>
                    <span className="font-mono text-foreground">
                      {activeSymbol === "XAUUSD" || activeSymbol === "XAGUSD" ? "100 oz"
                        : activeSymbol === "BTCUSD" || activeSymbol === "ETHUSD" ? "1 coin"
                        : activeSymbol === "US30" ? "1 index"
                        : "100,000"}
                    </span>
                  </div>
                  <p className="text-muted-foreground/60 px-3 py-2">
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
            <div className="flex items-center gap-3">
              {trades && trades.length > 0 && (() => {
                const totalPnl = trades.reduce((sum, trade) => {
                  const wsPrice = prices[trade.symbol];
                  const cur = wsPrice?.bid ?? trade.currentPrice ?? null;
                  const cs  = contractSizeFor(trade.symbol);
                  const pnl = cur != null
                    ? +((trade.type === "buy" ? cur - trade.openPrice : trade.openPrice - cur) * trade.lots * cs).toFixed(2)
                    : (trade.pnl ?? 0);
                  return sum + pnl;
                }, 0);
                return (
                  <>
                    <span className="text-xs text-muted-foreground bg-muted px-2 py-0.5 rounded-full">
                      {trades.length} open
                    </span>
                    <span className={`text-xs font-mono font-bold px-2 py-0.5 rounded-full ${
                      totalPnl > 0 ? "bg-success/15 text-success"
                      : totalPnl < 0 ? "bg-destructive/15 text-destructive"
                      : "bg-muted text-muted-foreground"
                    }`}>
                      Total {fmtPnl(+totalPnl.toFixed(2))}
                    </span>

                    {/* Close All button + confirmation dialog */}
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <button
                          disabled={closeAllPending}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-destructive/10 text-destructive border border-destructive/30 text-[11px] font-semibold hover:bg-destructive/20 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                        >
                          <Trash2 className="h-3 w-3" />
                          {closeAllPending ? "Closing…" : "Close All"}
                        </button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Close all {trades.length} open position{trades.length !== 1 ? "s" : ""}?</AlertDialogTitle>
                          <AlertDialogDescription>
                            Every active trade will be closed immediately at the current market price.
                            {totalPnl !== 0 && (
                              <span className={`block mt-2 font-semibold font-mono ${totalPnl > 0 ? "text-success" : "text-destructive"}`}>
                                Current total P&L: {fmtPnl(+totalPnl.toFixed(2))}
                              </span>
                            )}
                            <span className="block mt-1">This action cannot be undone.</span>
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={handleCloseAll}
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                          >
                            Yes, close all
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </>
                );
              })()}
            </div>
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
                    const cs           = contractSizeFor(trade.symbol);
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
                          {fmtPnl(livePnl)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-500/10 text-blue-400 border border-blue-500/30 text-[11px] font-semibold hover:bg-blue-500/20 disabled:opacity-40 transition-colors"
                              onClick={() => openEditModal(trade)}
                              title="Modify SL/TP"
                            >
                              <Pencil className="h-3 w-3" />
                              Edit
                            </button>
                            <button
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-destructive/10 text-destructive border border-destructive/30 text-[11px] font-semibold hover:bg-destructive/20 disabled:opacity-40 transition-colors"
                              onClick={() => handleCloseTrade(trade.id)}
                              disabled={closeTrade.isPending}
                            >
                              <X className="h-3 w-3" />
                              Close
                            </button>
                          </div>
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

    {/* ── Edit SL/TP Dialog ─────────────────────────────────────────────── */}
    {editTrade != null && (() => {
      // Derived validation — runs on every render so it always reflects the
      // latest editSl / editTp values AND the live mid-price.
      const modalMid  = rawBid ?? livePrice?.bid ?? null;
      const slVal     = editSl.trim() !== "" ? parseFloat(editSl) : null;
      const tpVal     = editTp.trim() !== "" ? parseFloat(editTp) : null;
      const isBuy     = editTrade.type === "buy";

      let slError: string | null = null;
      let tpError: string | null = null;
      if (modalMid != null) {
        if (slVal != null && !isNaN(slVal)) {
          if (isBuy  && slVal >= modalMid) slError = `Must be below ${fmt(modalMid)}`;
          if (!isBuy && slVal <= modalMid) slError = `Must be above ${fmt(modalMid)}`;
        }
        if (tpVal != null && !isNaN(tpVal)) {
          if (isBuy  && tpVal <= modalMid) tpError = `Must be above ${fmt(modalMid)}`;
          if (!isBuy && tpVal >= modalMid) tpError = `Must be below ${fmt(modalMid)}`;
        }
      }
      const hasErrors = slError != null || tpError != null;

      return (
        <Dialog open onOpenChange={(open) => { if (!open) setEditTrade(null); }}>
          {/* [&>button]:… overrides the auto-inserted Radix close button so it's
              visible on this custom dark background instead of blending in */}
          <DialogContent className="bg-[#0f1117] border border-white/10 text-white sm:max-w-sm [&>button]:text-white/70 [&>button]:hover:text-white [&>button]:hover:bg-white/10 [&>button]:rounded-md [&>button]:transition-colors">
            <DialogHeader className="pr-8">
              <DialogTitle className="text-base font-semibold flex items-center gap-2 flex-wrap">
                Modify SL / TP
                <span className={`text-xs font-medium px-1.5 py-0.5 rounded ${
                  isBuy
                    ? "bg-emerald-500/15 text-emerald-400"
                    : "bg-red-500/15 text-red-400"
                }`}>
                  {editTrade.type.toUpperCase()} {editTrade.symbol} × {editTrade.lots}
                </span>
              </DialogTitle>
            </DialogHeader>

            <div className="space-y-4 py-1">
              {/* ── Price info bar ── */}
              <div className="flex items-center justify-between rounded-md bg-white/5 border border-white/10 px-3 py-2">
                <div className="text-[11px] text-white/50">
                  Open price:&nbsp;
                  <span className="text-white/70 font-mono">{fmt(editTrade.openPrice)}</span>
                </div>
                <div className="text-[11px]">
                  <span className="text-white/50">Live price:&nbsp;</span>
                  {modalMid != null
                    ? <span className="font-mono font-semibold text-yellow-400">{fmt(modalMid)}</span>
                    : <span className="text-white/30">—</span>
                  }
                </div>
              </div>

              {/* ── Rule hint ── */}
              <p className="text-[11px] text-white/40">
                {isBuy
                  ? "BUY · SL must be below live price · TP must be above live price"
                  : "SELL · SL must be above live price · TP must be below live price"}
              </p>

              {/* ── Inputs ── */}
              <div className="grid grid-cols-2 gap-3">
                {/* Stop Loss */}
                <div className="space-y-1">
                  <Label className={`text-[11px] ${slError ? "text-red-400" : "text-white/60"}`}>
                    Stop Loss
                  </Label>
                  <Input
                    type="number"
                    step="any"
                    placeholder="None"
                    value={editSl}
                    onChange={(e) => setEditSl(e.target.value)}
                    className={`text-sm h-9 transition-colors ${
                      slError
                        ? "bg-red-500/10 border-red-500/70 text-red-300 focus-visible:ring-red-500/50"
                        : "bg-white/5 border-white/10 text-white"
                    }`}
                  />
                  {slError && (
                    <p className="text-[10px] text-red-400 leading-tight">{slError}</p>
                  )}
                </div>

                {/* Take Profit */}
                <div className="space-y-1">
                  <Label className={`text-[11px] ${tpError ? "text-red-400" : "text-white/60"}`}>
                    Take Profit
                  </Label>
                  <Input
                    type="number"
                    step="any"
                    placeholder="None"
                    value={editTp}
                    onChange={(e) => setEditTp(e.target.value)}
                    className={`text-sm h-9 transition-colors ${
                      tpError
                        ? "bg-red-500/10 border-red-500/70 text-red-300 focus-visible:ring-red-500/50"
                        : "bg-white/5 border-white/10 text-white"
                    }`}
                  />
                  {tpError && (
                    <p className="text-[10px] text-red-400 leading-tight">{tpError}</p>
                  )}
                </div>
              </div>

              <p className="text-[10px] text-white/30">Leave a field empty to remove that level.</p>
            </div>

            <DialogFooter className="flex-col gap-2 sm:flex-row sm:gap-2">
              <button
                className="flex-1 px-3 py-2 rounded-md border border-white/10 text-white/60 text-sm hover:bg-white/5 transition-colors"
                onClick={() => setEditTrade(null)}
              >
                Cancel
              </button>
              <button
                className="flex-1 px-3 py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                onClick={handleModifySltp}
                disabled={modifySltp.isPending || hasErrors}
                title={hasErrors ? "Fix the highlighted errors before saving" : undefined}
              >
                {modifySltp.isPending ? "Saving…" : "Save"}
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      );
    })()}
    </>
  );
}
