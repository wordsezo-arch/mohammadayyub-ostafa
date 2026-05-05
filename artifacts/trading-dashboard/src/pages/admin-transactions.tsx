import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { useAuth } from "@workspace/replit-auth-web";
import { format } from "date-fns";
import {
  Activity, ArrowLeft, CheckCircle, XCircle, Clock, AlertCircle,
  Bitcoin, CreditCard, ArrowDownCircle, ArrowUpCircle, RefreshCw,
  LogOut, ShieldAlert, ImageIcon, Eye, SlidersHorizontal, RotateCcw,
  TrendingUp, DollarSign, Percent, BarChart3,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";

interface AdminCheck { isAdmin: boolean; userId: string | null; configured: boolean; }

interface Tx {
  id: number;
  type: "deposit" | "withdrawal";
  method: "crypto_trc20" | "card_visa" | "card_mastercard" | "whish_money";
  amount: number;
  fee: number;
  currency: string;
  status: "pending" | "completed" | "failed" | "cancelled";
  address: string | null;
  cardLast4: string | null;
  note: string | null;
  txid: string | null;
  txidVerified: string | null;
  screenshotUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

interface PlatformProfit {
  totalCommissions: number;
  openCommissions: number;
  closedCommissions: number;
  totalTrades: number;
  openTrades: number;
  closedTrades: number;
}

async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: "include", ...options });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? "Request failed");
  return data as T;
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { icon: React.ReactNode; label: string; cls: string }> = {
    pending:   { icon: <Clock className="h-3 w-3" />,       label: "Pending",   cls: "bg-yellow-500/15 text-yellow-400 border border-yellow-500/30" },
    completed: { icon: <CheckCircle className="h-3 w-3" />, label: "Completed", cls: "bg-emerald-500/15 text-emerald-400 border border-emerald-500/30" },
    failed:    { icon: <XCircle className="h-3 w-3" />,     label: "Failed",    cls: "bg-red-500/15 text-red-400 border border-red-500/30" },
    cancelled: { icon: <AlertCircle className="h-3 w-3" />, label: "Rejected",  cls: "bg-zinc-500/15 text-zinc-400 border border-zinc-500/30" },
  };
  const { icon, label, cls } = map[status] ?? map.pending;
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${cls}`}>
      {icon}{label}
    </span>
  );
}

function MethodLabel({ method }: { method: string }) {
  if (method === "crypto_trc20") return <span className="flex items-center gap-1 text-yellow-400"><Bitcoin className="h-3.5 w-3.5" />USDT TRC20</span>;
  if (method === "card_visa")    return <span className="flex items-center gap-1 text-blue-400"><CreditCard className="h-3.5 w-3.5" />Visa</span>;
  if (method === "whish_money")  return (
    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold"
      style={{ background: "linear-gradient(90deg,#00b06b22,#f7941d22)", color: "#00b06b", border: "1px solid #00b06b55" }}>
      <span style={{ color: "#f7941d" }}>●</span> Whish Money
    </span>
  );
  return <span className="flex items-center gap-1 text-orange-400"><CreditCard className="h-3.5 w-3.5" />Mastercard</span>;
}

function ScreenshotModal({ url, onClose }: { url: string; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4" onClick={onClose}>
      <div className="relative max-w-3xl w-full bg-card border border-border rounded-xl overflow-hidden shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <div className="flex items-center gap-2 text-sm font-semibold"><ImageIcon className="h-4 w-4 text-primary" />Payment Screenshot</div>
          <button onClick={onClose} className="h-7 w-7 rounded-md flex items-center justify-center hover:bg-accent text-muted-foreground hover:text-foreground transition-colors">
            <XCircle className="h-4 w-4" />
          </button>
        </div>
        <div className="p-4 bg-muted/20">
          <img src={url} alt="Payment screenshot" className="w-full max-h-[70vh] object-contain rounded-lg" />
        </div>
        <div className="px-4 py-3 border-t border-border flex justify-between items-center">
          <p className="text-xs text-muted-foreground">Verify this matches the on-chain transaction before approving.</p>
          <a href={url} download="payment-screenshot.png" className="text-xs text-primary hover:underline">Download</a>
        </div>
      </div>
    </div>
  );
}

type FilterStatus = "all" | "pending" | "completed" | "cancelled";

const SYMBOLS = ["XAUUSD", "XAGUSD", "BTCUSD", "ETHUSD", "EURUSD", "GBPUSD", "USDJPY", "US30"] as const;

// Default spread presets per symbol (reasonable starting points)
const DEFAULT_SPREADS: Record<string, string> = {
  XAUUSD: "0.30", XAGUSD: "0.05", BTCUSD: "50.00", ETHUSD: "5.00",
  EURUSD: "0.00020", GBPUSD: "0.00020", USDJPY: "0.030", US30: "5.00",
};

export default function AdminTransactions() {
  const { logout } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [filter, setFilter] = useState<FilterStatus>("pending");
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  // Per-symbol offset input values
  const [offsetInputs, setOffsetInputs] = useState<Record<string, string>>(
    Object.fromEntries(SYMBOLS.map(s => [s, "0"])),
  );

  // Per-symbol spread input values
  const [spreadInputs, setSpreadInputs] = useState<Record<string, string>>(
    Object.fromEntries(SYMBOLS.map(s => [s, DEFAULT_SPREADS[s] ?? "0"])),
  );

  // Global commission input
  const [commissionInput, setCommissionInput] = useState("0");

  const { data: check, isLoading: checkLoading } = useQuery<AdminCheck>({
    queryKey: ["admin-check"],
    queryFn: () => apiFetch<AdminCheck>("/api/admin/check"),
    retry: false,
  });

  const { data: txs, isLoading: txsLoading, refetch } = useQuery<Tx[]>({
    queryKey: ["admin-transactions"],
    queryFn: () => apiFetch<Tx[]>("/api/admin/transactions"),
    enabled: check?.isAdmin === true,
    refetchInterval: 10000,
  });

  // Fetch current offsets
  const { data: serverOffsets } = useQuery<Record<string, number>>({
    queryKey: ["admin-price-offsets"],
    queryFn: () => apiFetch<Record<string, number>>("/api/admin/price-offsets"),
    enabled: check?.isAdmin === true,
    refetchInterval: 30_000,
  });

  // Fetch current spreads
  const { data: serverSpreads } = useQuery<Record<string, number>>({
    queryKey: ["admin-price-spreads"],
    queryFn: () => apiFetch<Record<string, number>>("/api/admin/price-spreads"),
    enabled: check?.isAdmin === true,
    refetchInterval: 30_000,
  });

  // Fetch commission
  const { data: serverCommission } = useQuery<{ commissionPerTrade: number }>({
    queryKey: ["admin-commission"],
    queryFn: () => apiFetch<{ commissionPerTrade: number }>("/api/admin/commission"),
    enabled: check?.isAdmin === true,
    refetchInterval: 30_000,
  });

  // Fetch platform profit
  const { data: platformProfit, refetch: refetchProfit } = useQuery<PlatformProfit>({
    queryKey: ["admin-platform-profit"],
    queryFn: () => apiFetch<PlatformProfit>("/api/admin/platform-profit"),
    enabled: check?.isAdmin === true,
    refetchInterval: 15_000,
  });

  // Sync server offsets → local input state
  useEffect(() => {
    if (!serverOffsets) return;
    setOffsetInputs(prev => {
      const next = { ...prev };
      for (const sym of SYMBOLS) next[sym] = (serverOffsets[sym] ?? 0).toString();
      return next;
    });
  }, [serverOffsets]);

  // Sync server spreads → local input state
  useEffect(() => {
    if (!serverSpreads) return;
    setSpreadInputs(prev => {
      const next = { ...prev };
      for (const sym of SYMBOLS) next[sym] = (serverSpreads[sym] ?? 0).toString();
      return next;
    });
  }, [serverSpreads]);

  // Sync server commission → local input state
  useEffect(() => {
    if (serverCommission == null) return;
    setCommissionInput(serverCommission.commissionPerTrade.toString());
  }, [serverCommission]);

  const setOffsetMutation = useMutation({
    mutationFn: ({ symbol, offset }: { symbol: string; offset: number }) =>
      apiFetch<{ symbol: string; offset: number }>(`/api/admin/price-offsets/${symbol}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ offset }),
      }),
    onSuccess: ({ symbol, offset }) => {
      toast({ title: "Offset saved", description: `${symbol}: ${offset >= 0 ? "+" : ""}${offset}` });
      qc.invalidateQueries({ queryKey: ["admin-price-offsets"] });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const setSpreadMutation = useMutation({
    mutationFn: ({ symbol, spread }: { symbol: string; spread: number }) =>
      apiFetch<{ symbol: string; spread: number }>(`/api/admin/price-spreads/${symbol}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ spread }),
      }),
    onSuccess: ({ symbol, spread }) => {
      toast({ title: "Spread saved", description: `${symbol}: ${spread}` });
      qc.invalidateQueries({ queryKey: ["admin-price-spreads"] });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const setCommissionMutation = useMutation({
    mutationFn: (amount: number) =>
      apiFetch<{ commissionPerTrade: number }>("/api/admin/commission", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount }),
      }),
    onSuccess: ({ commissionPerTrade }) => {
      toast({ title: "Commission saved", description: `$${commissionPerTrade.toFixed(2)} per trade` });
      qc.invalidateQueries({ queryKey: ["admin-commission"] });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const approveMutation = useMutation({
    mutationFn: (id: number) => apiFetch<Tx>(`/api/admin/transactions/${id}/approve`, { method: "POST" }),
    onSuccess: (tx) => {
      const verb = tx.type === "deposit" ? "Deposit approved" : "Withdrawal completed";
      toast({ title: verb, description: `#${tx.id} — wallet balance updated instantly.` });
      qc.invalidateQueries({ queryKey: ["admin-transactions"] });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const rejectMutation = useMutation({
    mutationFn: (id: number) => apiFetch<Tx>(`/api/admin/transactions/${id}/reject`, { method: "POST" }),
    onSuccess: (tx) => {
      const msg = tx.type === "withdrawal" ? `#${tx.id} rejected — locked funds refunded to balance.` : `#${tx.id} rejected.`;
      toast({ title: "Rejected", description: msg });
      qc.invalidateQueries({ queryKey: ["admin-transactions"] });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const filtered = txs?.filter(tx =>
    filter === "all" ? true :
    filter === "cancelled" ? (tx.status === "cancelled" || tx.status === "failed") :
    tx.status === filter
  ) ?? [];

  const counts = {
    all:       txs?.length ?? 0,
    pending:   txs?.filter(t => t.status === "pending").length ?? 0,
    completed: txs?.filter(t => t.status === "completed").length ?? 0,
    cancelled: txs?.filter(t => t.status === "cancelled" || t.status === "failed").length ?? 0,
  };
  const totalPending   = txs?.filter(t => t.status === "pending").reduce((s, t) => s + t.amount, 0) ?? 0;
  const totalCompleted = txs?.filter(t => t.status === "completed").reduce((s, t) => s + t.amount, 0) ?? 0;

  if (checkLoading) return (
    <div className="min-h-screen bg-background flex items-center justify-center">
      <div className="h-8 w-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
    </div>
  );

  if (!check?.isAdmin) return (
    <div className="min-h-screen bg-background flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-card border border-border rounded-xl p-8 text-center space-y-5">
        <div className="flex justify-center">
          <div className="h-16 w-16 rounded-full bg-destructive/10 flex items-center justify-center">
            <ShieldAlert className="h-8 w-8 text-destructive" />
          </div>
        </div>
        <div><h1 className="text-xl font-bold">Access Denied</h1><p className="text-muted-foreground text-sm mt-2">Administrators only.</p></div>
        {check?.userId && (
          <div className="rounded-lg bg-muted/50 border border-border p-4 text-left space-y-2">
            <p className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">Your User ID</p>
            <code className="text-sm font-mono text-foreground break-all">{check.userId}</code>
            <p className="text-xs text-muted-foreground">{check.configured ? "Your ID does not match the configured admin." : "Set this as ADMIN_USER_ID to gain access."}</p>
          </div>
        )}
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-primary hover:underline"><ArrowLeft className="h-4 w-4" />Back to Dashboard</Link>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-background text-foreground">
      {lightboxUrl && <ScreenshotModal url={lightboxUrl} onClose={() => setLightboxUrl(null)} />}

      <header className="h-14 flex items-center justify-between px-6 border-b border-border bg-card">
        <div className="flex items-center gap-3">
          <TrendingUp className="h-5 w-5 text-primary" />
          <span className="font-bold tracking-tight">Nova<span className="text-primary">Trade</span></span>
          <span className="text-muted-foreground text-sm">/ Admin</span>
        </div>
        <div className="flex items-center gap-2 sm:gap-4">
          <nav className="flex items-center gap-1 sm:gap-2">
            <span className="text-xs sm:text-sm font-semibold text-primary px-2 py-1 rounded bg-primary/10">
              Transactions
            </span>
            <Link href="/admin/users"
              className="text-xs sm:text-sm text-muted-foreground hover:text-foreground px-2 py-1 rounded hover:bg-muted transition-colors">
              Users
            </Link>
            <Link href="/admin/kyc"
              className="text-xs sm:text-sm text-muted-foreground hover:text-foreground px-2 py-1 rounded hover:bg-muted transition-colors">
              KYC
            </Link>
          </nav>
          <div className="w-px h-4 bg-border hidden sm:block" />
          <Link href="/" className="flex items-center gap-1.5 text-xs sm:text-sm text-muted-foreground hover:text-foreground transition-colors">
            <ArrowLeft className="h-4 w-4" /><span className="hidden sm:inline">Dashboard</span>
          </Link>
          <button onClick={logout} className="flex items-center gap-1.5 text-xs sm:text-sm text-muted-foreground hover:text-destructive transition-colors">
            <LogOut className="h-4 w-4" /><span className="hidden sm:inline">Logout</span>
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-6 space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold">Transaction Management</h1>
            <p className="text-muted-foreground text-sm mt-1">
              Deposits: approve to credit <em>amount − $1 fee</em>. Withdrawals: click <strong>Complete</strong> once sent — locked funds stay deducted. Reject to refund.
            </p>
          </div>
          <button onClick={() => { void refetch(); void refetchProfit(); }}
            className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground border border-border rounded-md px-3 py-1.5 hover:bg-accent transition-colors">
            <RefreshCw className="h-3.5 w-3.5" />Refresh
          </button>
        </div>

        {/* ── Platform Profit ─────────────────────────────────────────────── */}
        <div className="bg-card border border-border rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-border flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-emerald-400" />
            <h2 className="font-semibold text-sm">Platform Profit</h2>
            <span className="text-xs text-muted-foreground ml-auto">Commissions collected from trade opens</span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 p-4">
            {[
              { label: "Total Commissions", value: `$${(platformProfit?.totalCommissions ?? 0).toFixed(2)}`, sub: "all trades", icon: <DollarSign className="h-4 w-4" />, cls: "text-emerald-400" },
              { label: "From Open Trades",  value: `$${(platformProfit?.openCommissions   ?? 0).toFixed(2)}`, sub: "currently open", icon: <BarChart3 className="h-4 w-4" />, cls: "text-blue-400" },
              { label: "From Closed Trades",value: `$${(platformProfit?.closedCommissions ?? 0).toFixed(2)}`, sub: "already closed", icon: <CheckCircle className="h-4 w-4" />, cls: "text-foreground" },
              { label: "Total Trades",      value: platformProfit?.totalTrades  ?? "—", sub: "all time",      icon: <BarChart3 className="h-4 w-4" />, cls: "text-foreground" },
              { label: "Open Positions",    value: platformProfit?.openTrades   ?? "—", sub: "live now",      icon: <Activity className="h-4 w-4" />,  cls: "text-yellow-400" },
              { label: "Closed Positions",  value: platformProfit?.closedTrades ?? "—", sub: "historical",    icon: <CheckCircle className="h-4 w-4" />, cls: "text-muted-foreground" },
            ].map(s => (
              <div key={s.label} className="bg-muted/30 rounded-lg p-3 border border-border/50">
                <div className={`flex items-center gap-1.5 text-xs text-muted-foreground mb-1 ${s.cls}`}>{s.icon}<span>{s.label}</span></div>
                <p className={`text-xl font-bold font-mono ${s.cls}`}>{s.value}</p>
                <p className="text-xs text-muted-foreground mt-0.5">{s.sub}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Transaction Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            { label: "Total",     value: counts.all,       sub: "all time",                            cls: "text-foreground" },
            { label: "Pending",   value: counts.pending,   sub: `$${totalPending.toFixed(2)} awaiting`, cls: "text-yellow-400" },
            { label: "Completed", value: counts.completed, sub: `$${totalCompleted.toFixed(2)} done`,   cls: "text-emerald-400" },
            { label: "Rejected",  value: counts.cancelled, sub: "refunded",                             cls: "text-zinc-400" },
          ].map(s => (
            <div key={s.label} className="bg-card border border-border rounded-lg p-4">
              <p className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">{s.label}</p>
              <p className={`text-2xl font-bold mt-1 ${s.cls}`}>{txsLoading ? "—" : s.value}</p>
              <p className="text-xs text-muted-foreground mt-0.5">{s.sub}</p>
            </div>
          ))}
        </div>

        {/* Filter */}
        <div className="flex gap-1 p-1 bg-muted rounded-lg w-fit">
          {(["all", "pending", "completed", "cancelled"] as FilterStatus[]).map(f => (
            <button key={f} onClick={() => setFilter(f)}
              className={`px-4 py-1.5 rounded-md text-sm font-medium capitalize transition-colors ${filter === f ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>
              {f === "cancelled" ? "Rejected" : f.charAt(0).toUpperCase() + f.slice(1)}
              {f !== "all" && <span className="ml-1.5 text-xs opacity-60">{counts[f]}</span>}
            </button>
          ))}
        </div>

        {/* Transactions Table */}
        <div className="bg-card border border-border rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs text-muted-foreground bg-muted/50 border-b border-border">
                <tr>
                  <th className="px-3 py-3 font-medium">ID</th>
                  <th className="px-3 py-3 font-medium">Date</th>
                  <th className="px-3 py-3 font-medium">Type</th>
                  <th className="px-3 py-3 font-medium">Method</th>
                  <th className="px-3 py-3 font-medium">Address / Details</th>
                  <th className="px-3 py-3 font-medium">Screenshot</th>
                  <th className="px-3 py-3 font-medium text-right">Amount</th>
                  <th className="px-3 py-3 font-medium text-right">Fee</th>
                  <th className="px-3 py-3 font-medium text-right">Net</th>
                  <th className="px-3 py-3 font-medium">Status</th>
                  <th className="px-3 py-3 font-medium text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {txsLoading ? (
                  <tr><td colSpan={11} className="p-8 text-center text-muted-foreground">Loading…</td></tr>
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="p-12 text-center text-muted-foreground">
                      <p className="text-base font-medium">No {filter !== "all" ? filter : ""} transactions</p>
                    </td>
                  </tr>
                ) : (
                  filtered.map(tx => {
                    const isPending = tx.status === "pending";
                    const isWorking = approveMutation.isPending || rejectMutation.isPending;
                    const fee = tx.fee ?? 1;
                    const netLabel = tx.type === "deposit"
                      ? `+$${(tx.amount - fee).toFixed(2)}`
                      : `−$${(tx.amount + fee).toFixed(2)}`;
                    const netCls = tx.type === "deposit" ? "text-emerald-400" : "text-red-400";

                    return (
                      <tr key={tx.id} className={`hover:bg-muted/30 transition-colors ${isPending ? "bg-yellow-500/[0.03]" : ""}`}>
                        <td className="px-3 py-3 font-mono text-muted-foreground text-xs">#{tx.id}</td>
                        <td className="px-3 py-3 font-mono text-muted-foreground text-xs whitespace-nowrap">
                          {format(new Date(tx.createdAt), "MMM d, HH:mm")}
                        </td>
                        <td className="px-3 py-3">
                          <span className={`inline-flex items-center gap-1 text-xs font-bold uppercase ${tx.type === "deposit" ? "text-emerald-400" : "text-red-400"}`}>
                            {tx.type === "deposit" ? <ArrowDownCircle className="h-3.5 w-3.5" /> : <ArrowUpCircle className="h-3.5 w-3.5" />}
                            {tx.type}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-xs"><MethodLabel method={tx.method} /></td>
                        <td className="px-3 py-3 text-xs max-w-[180px]">
                          {tx.method === "whish_money" ? (
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-1">
                                <span className="inline-flex items-center gap-1 text-[9px] font-black px-1.5 py-0.5 rounded-full"
                                  style={{ background: "linear-gradient(90deg,#00b06b22,#f7941d22)", color: "#00b06b", border: "1px solid #00b06b44" }}>
                                  W
                                </span>
                                <span className="font-mono text-foreground truncate" title={tx.address ?? ""}>
                                  {tx.address ?? "—"}
                                </span>
                              </div>
                              {tx.note && (() => {
                                const m = tx.note.match(/Recipient:\s*(.+?),\s*Phone:/);
                                return m ? (
                                  <div className="text-muted-foreground truncate" title={m[1]}>{m[1]}</div>
                                ) : null;
                              })()}
                            </div>
                          ) : (
                            <span className="text-muted-foreground font-mono truncate block" title={tx.address ?? tx.note ?? undefined}>
                              {tx.address ?? (tx.cardLast4 ? `···· ${tx.cardLast4}` : tx.note ?? "—")}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3">
                          {tx.screenshotUrl ? (
                            <button onClick={() => setLightboxUrl(tx.screenshotUrl!)} className="group flex items-center gap-1" title="View screenshot">
                              <img src={tx.screenshotUrl} alt="proof" className="h-9 w-14 object-cover rounded border border-border group-hover:border-primary transition-colors" />
                              <Eye className="h-3.5 w-3.5 text-muted-foreground group-hover:text-primary transition-colors" />
                            </button>
                          ) : (
                            <span className="text-xs text-muted-foreground italic">—</span>
                          )}
                        </td>
                        <td className="px-3 py-3 font-mono text-xs text-right text-foreground">${tx.amount.toFixed(2)}</td>
                        <td className="px-3 py-3 font-mono text-xs text-right text-muted-foreground">−${fee.toFixed(2)}</td>
                        <td className={`px-3 py-3 font-mono font-bold text-xs text-right ${netCls}`}>{netLabel}</td>
                        <td className="px-3 py-3"><StatusBadge status={tx.status} /></td>
                        <td className="px-3 py-3">
                          <div className="flex items-center justify-center gap-1.5">
                            {isPending ? (
                              <>
                                <button disabled={isWorking} onClick={() => approveMutation.mutate(tx.id)}
                                  className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-xs font-semibold hover:bg-emerald-500/20 disabled:opacity-40 transition-colors whitespace-nowrap">
                                  <CheckCircle className="h-3 w-3" />
                                  {tx.type === "withdrawal" ? "Complete" : "Approve"}
                                </button>
                                <button disabled={isWorking} onClick={() => rejectMutation.mutate(tx.id)}
                                  className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-red-500/10 text-red-400 border border-red-500/30 text-xs font-semibold hover:bg-red-500/20 disabled:opacity-40 transition-colors">
                                  <XCircle className="h-3 w-3" />Reject
                                </button>
                              </>
                            ) : (
                              <span className="text-xs text-muted-foreground italic">—</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {txs && txs.length > 0 && (
            <div className="px-4 py-3 border-t border-border bg-muted/20 text-xs text-muted-foreground flex items-center justify-between gap-4 flex-wrap">
              <span>
                <strong>Deposits:</strong> Approve → user gets <em>amount − $1</em>.
                {" "}<strong>Withdrawals:</strong> Complete → marks sent (funds already locked). Reject → auto-refunds balance.
              </span>
              <span className="font-mono shrink-0">Auto-refresh 10s</span>
            </div>
          )}
        </div>

        {/* ── Commission Panel ──────────────────────────────────────────────── */}
        <div className="bg-card border border-border rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-border flex items-center gap-2">
            <DollarSign className="h-4 w-4 text-primary" />
            <h2 className="font-semibold text-sm">Commission per Trade</h2>
            <p className="text-xs text-muted-foreground ml-auto">
              Fixed USD fee deducted from user balance on every trade open. Persisted to database.
            </p>
          </div>
          <div className="p-4 flex items-end gap-4 flex-wrap">
            <div className="space-y-1.5">
              <label className="text-xs text-muted-foreground uppercase tracking-wider font-semibold">Commission Amount (USD)</label>
              <div className="flex items-center gap-2">
                <span className="text-muted-foreground text-sm font-mono">$</span>
                <input
                  type="number"
                  min="0"
                  step="0.50"
                  value={commissionInput}
                  onChange={e => setCommissionInput(e.target.value)}
                  className="w-32 bg-background border border-border rounded-md px-3 py-1.5 text-sm font-mono focus:outline-none focus:ring-1 focus:ring-primary"
                />
              </div>
              <div className="flex gap-1 mt-1">
                {[0, 1, 2, 5, 10].map(v => (
                  <button key={v} onClick={() => setCommissionInput(v.toString())}
                    className="px-2 py-0.5 text-xs rounded border border-border hover:border-primary hover:text-primary transition-colors text-muted-foreground">
                    ${v}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2 pb-0.5">
              <button
                onClick={() => {
                  const v = parseFloat(commissionInput);
                  if (!isNaN(v) && v >= 0) setCommissionMutation.mutate(v);
                }}
                disabled={setCommissionMutation.isPending}
                className="flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-primary/10 text-primary border border-primary/30 text-sm font-semibold hover:bg-primary hover:text-primary-foreground disabled:opacity-40 transition-colors"
              >
                <CheckCircle className="h-3.5 w-3.5" />Apply
              </button>
              <div className="text-xs text-muted-foreground">
                Current: <span className="font-mono font-semibold text-foreground">
                  ${serverCommission?.commissionPerTrade.toFixed(2) ?? "0.00"}
                </span> / trade
              </div>
            </div>
          </div>
        </div>

        {/* ── Spread Panel ──────────────────────────────────────────────────── */}
        <div className="bg-card border border-border rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-border flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Percent className="h-4 w-4 text-primary" />
              <h2 className="font-semibold text-sm">Spread (Buy/Sell Split)</h2>
            </div>
            <p className="text-xs text-muted-foreground">
              Full spread in price units. Buy = mid + spread/2 · Sell = mid − spread/2. Persisted to database.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-muted-foreground bg-muted/50 border-b border-border">
                <tr>
                  <th className="px-4 py-2.5 text-left font-medium">Symbol</th>
                  <th className="px-4 py-2.5 text-left font-medium">Current Spread</th>
                  <th className="px-4 py-2.5 text-left font-medium">Buy offset</th>
                  <th className="px-4 py-2.5 text-left font-medium">Sell offset</th>
                  <th className="px-4 py-2.5 text-left font-medium">Set Spread</th>
                  <th className="px-4 py-2.5 text-left font-medium">Presets</th>
                  <th className="px-4 py-2.5 text-left font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {SYMBOLS.map((sym) => {
                  const current   = serverSpreads?.[sym] ?? 0;
                  const inputVal  = spreadInputs[sym] ?? "0";
                  const half      = current / 2;
                  const dp        = sym === "EURUSD" || sym === "GBPUSD" || sym === "USDJPY" ? 5 : 2;
                  const isSaving  = setSpreadMutation.isPending;

                  const presets = sym === "XAUUSD" ? [0.10, 0.30, 0.50, 1.00]
                    : sym === "XAGUSD"              ? [0.02, 0.05, 0.10]
                    : sym === "BTCUSD"              ? [10,   50,   100]
                    : sym === "ETHUSD"              ? [1,    5,    10]
                    : sym === "US30"                ? [1,    5,    10]
                    : sym === "USDJPY"              ? [0.01, 0.02, 0.05]
                    : [0.00010, 0.00020, 0.00050];   // EURUSD / GBPUSD

                  return (
                    <tr key={sym} className="hover:bg-muted/20 transition-colors">
                      <td className="px-4 py-3 font-mono font-bold text-foreground">{sym}</td>
                      <td className="px-4 py-3">
                        <span className={`font-mono text-sm font-semibold ${current === 0 ? "text-muted-foreground" : "text-primary"}`}>
                          {current.toFixed(dp)}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-emerald-400">
                        +{half.toFixed(dp)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-red-400">
                        −{half.toFixed(dp)}
                      </td>
                      <td className="px-4 py-3">
                        <input
                          type="number"
                          min="0"
                          step={presets[0]}
                          value={inputVal}
                          onChange={e => setSpreadInputs(p => ({ ...p, [sym]: e.target.value }))}
                          className="w-28 bg-background border border-border rounded-md px-2 py-1 text-sm font-mono focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1 flex-wrap">
                          {presets.map((p) => (
                            <button
                              key={p}
                              onClick={() => setSpreadInputs(prev => ({ ...prev, [sym]: p.toString() }))}
                              className="px-1.5 py-0.5 text-xs font-mono rounded border border-border hover:bg-accent hover:border-primary transition-colors text-muted-foreground hover:text-foreground"
                            >
                              {p}
                            </button>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => {
                              const v = parseFloat(inputVal);
                              if (!isNaN(v) && v >= 0) setSpreadMutation.mutate({ symbol: sym, spread: v });
                            }}
                            disabled={isSaving}
                            className="flex items-center gap-1 px-3 py-1 rounded-md bg-primary/10 text-primary border border-primary/30 text-xs font-semibold hover:bg-primary hover:text-primary-foreground disabled:opacity-40 transition-colors"
                          >
                            <CheckCircle className="h-3 w-3" />Apply
                          </button>
                          <button
                            onClick={() => {
                              setSpreadInputs(p => ({ ...p, [sym]: "0" }));
                              setSpreadMutation.mutate({ symbol: sym, spread: 0 });
                            }}
                            disabled={isSaving || current === 0}
                            title="Remove spread"
                            className="flex items-center gap-1 px-2 py-1 rounded-md bg-muted border border-border text-xs text-muted-foreground hover:text-foreground disabled:opacity-30 transition-colors"
                          >
                            <RotateCcw className="h-3 w-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="px-4 py-3 border-t border-border bg-muted/20 text-xs text-muted-foreground">
            <strong>How it works:</strong> The full spread is split in half. Traders buying pay mid + half (Ask), traders selling receive mid − half (Bid).
            The difference is the platform's spread revenue, embedded in execution prices.
          </div>
        </div>

        {/* ── Price Offset Panel ─────────────────────────────────────────── */}
        <div className="bg-card border border-border rounded-lg overflow-hidden">
          <div className="px-4 py-3 border-b border-border flex items-center justify-between">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-primary" />
              <h2 className="font-semibold text-sm">Price Offset</h2>
            </div>
            <p className="text-xs text-muted-foreground">
              Nudge the live mid-price by a fixed amount to match the chart. Persisted to database.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-muted-foreground bg-muted/50 border-b border-border">
                <tr>
                  <th className="px-4 py-2.5 text-left font-medium">Symbol</th>
                  <th className="px-4 py-2.5 text-left font-medium">Chart Source</th>
                  <th className="px-4 py-2.5 text-left font-medium">Current Offset</th>
                  <th className="px-4 py-2.5 text-left font-medium">Set Offset</th>
                  <th className="px-4 py-2.5 text-left font-medium">Quick Nudge</th>
                  <th className="px-4 py-2.5 text-left font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {SYMBOLS.map((sym) => {
                  const step     = sym === "EURUSD" || sym === "GBPUSD" || sym === "USDJPY" ? 0.0001 : 0.01;
                  const current  = serverOffsets?.[sym] ?? 0;
                  const inputVal = offsetInputs[sym] ?? "0";
                  const chart    = sym === "XAUUSD" ? "OANDA:XAUUSD"
                                 : sym === "XAGUSD" ? "TVC:SILVER"
                                 : sym === "BTCUSD" ? "BINANCE:BTCUSDT"
                                 : sym === "ETHUSD" ? "BINANCE:ETHUSDT"
                                 : sym === "US30"   ? "CBOT:YM1!"
                                 : `OANDA:${sym}`;
                  const isSaving = setOffsetMutation.isPending;
                  const nudge = (delta: number) => {
                    const next = +((parseFloat(inputVal) || 0) + delta).toFixed(5);
                    setOffsetInputs(p => ({ ...p, [sym]: next.toString() }));
                  };
                  const save = () => {
                    const v = parseFloat(inputVal);
                    if (isNaN(v)) return;
                    setOffsetMutation.mutate({ symbol: sym, offset: v });
                  };
                  return (
                    <tr key={sym} className="hover:bg-muted/20 transition-colors">
                      <td className="px-4 py-3 font-mono font-bold text-foreground">{sym}</td>
                      <td className="px-4 py-3 text-xs text-muted-foreground font-mono">{chart}</td>
                      <td className="px-4 py-3">
                        <span className={`font-mono text-sm font-semibold ${current === 0 ? "text-muted-foreground" : current > 0 ? "text-emerald-400" : "text-red-400"}`}>
                          {current >= 0 ? "+" : ""}{current}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <input
                          type="number"
                          step={step}
                          value={inputVal}
                          onChange={e => setOffsetInputs(p => ({ ...p, [sym]: e.target.value }))}
                          className="w-28 bg-background border border-border rounded-md px-2 py-1 text-sm font-mono focus:outline-none focus:ring-1 focus:ring-primary"
                        />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1">
                          {[-1, -0.1, -0.01, +0.01, +0.1, +1].map((d) => (
                            <button
                              key={d}
                              onClick={() => nudge(d)}
                              className="px-1.5 py-0.5 text-xs font-mono rounded border border-border hover:bg-accent hover:border-primary transition-colors text-muted-foreground hover:text-foreground"
                            >
                              {d > 0 ? `+${d}` : d}
                            </button>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={save}
                            disabled={isSaving}
                            className="flex items-center gap-1 px-3 py-1 rounded-md bg-primary/10 text-primary border border-primary/30 text-xs font-semibold hover:bg-primary hover:text-primary-foreground disabled:opacity-40 transition-colors"
                          >
                            <CheckCircle className="h-3 w-3" />Apply
                          </button>
                          <button
                            onClick={() => {
                              setOffsetInputs(p => ({ ...p, [sym]: "0" }));
                              setOffsetMutation.mutate({ symbol: sym, offset: 0 });
                            }}
                            disabled={isSaving || current === 0}
                            title="Reset to 0"
                            className="flex items-center gap-1 px-2 py-1 rounded-md bg-muted border border-border text-xs text-muted-foreground hover:text-foreground disabled:opacity-30 transition-colors"
                          >
                            <RotateCcw className="h-3 w-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="px-4 py-3 border-t border-border bg-muted/20 text-xs text-muted-foreground">
            <strong>How to use:</strong> Open the terminal, note the gap between the chart price and the button price.
            Enter that difference as the offset (e.g. chart shows 4,535 and button shows 4,532 → offset = <code className="font-mono">+3</code>).
            Click <strong>Apply</strong>. The button price updates instantly without a restart.
          </div>
        </div>

      </main>
    </div>
  );
}
