import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { useAuth } from "@workspace/replit-auth-web";
import { format } from "date-fns";
import {
  Activity, ArrowLeft, LogOut, ShieldAlert, Users, Search,
  DollarSign, TrendingUp, TrendingDown, ChevronDown, ChevronUp,
  X, Plus, Minus, RefreshCw, BarChart3, Clock, CheckCircle,
  XCircle, AlertCircle, ArrowUpDown, History, Edit3,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";

// ── Types ─────────────────────────────────────────────────────────────────────

interface AdminCheck { isAdmin: boolean; userId: string | null; configured: boolean; }

interface UserRow {
  id: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  profileImageUrl: string | null;
  createdAt: string;
  balance: number;
  realizedPnl: number;
  totalCommissions: number;
  openTrades: number;
  totalTrades: number;
}

interface Trade {
  id: number;
  symbol: string;
  type: "buy" | "sell";
  lots: number;
  openPrice: number;
  closePrice: number | null;
  currentPrice: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  pnl: number;
  commission: number;
  status: "open" | "closed";
  openedAt: string;
  closedAt: string | null;
}

interface Tx {
  id: number;
  type: string;
  method: string;
  amount: number;
  fee: number;
  currency: string;
  status: string;
  note: string | null;
  createdAt: string;
}

// ── API helper ────────────────────────────────────────────────────────────────

async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(path, { credentials: "include", ...options });
  const data = await res.json();
  if (!res.ok) throw new Error((data as { error?: string }).error ?? "Request failed");
  return data as T;
}

// ── Small components ──────────────────────────────────────────────────────────

function Avatar({ user }: { user: UserRow }) {
  const initials = [user.firstName, user.lastName]
    .filter(Boolean).map(n => n![0].toUpperCase()).join("") || "?";
  if (user.profileImageUrl) {
    return <img src={user.profileImageUrl} alt={initials} className="h-10 w-10 rounded-full object-cover ring-2 ring-border" />;
  }
  const colours = ["bg-blue-500", "bg-emerald-500", "bg-violet-500", "bg-amber-500", "bg-rose-500"];
  const colour  = colours[user.id.charCodeAt(0) % colours.length];
  return (
    <div className={`h-10 w-10 rounded-full ${colour} flex items-center justify-center text-white font-bold text-sm ring-2 ring-border`}>
      {initials}
    </div>
  );
}

function PnlBadge({ value }: { value: number }) {
  if (value === 0) return <span className="text-muted-foreground font-mono text-xs">$0.00</span>;
  return (
    <span className={`font-mono text-xs font-semibold ${value > 0 ? "text-emerald-400" : "text-red-400"}`}>
      {value > 0 ? "+" : ""}${value.toFixed(2)}
    </span>
  );
}

function StatusDot({ status }: { status: string }) {
  const map: Record<string, { cls: string; label: string }> = {
    open:      { cls: "bg-yellow-400", label: "Open" },
    closed:    { cls: "bg-zinc-400",   label: "Closed" },
    completed: { cls: "bg-emerald-400",label: "Completed" },
    pending:   { cls: "bg-yellow-400", label: "Pending" },
    cancelled: { cls: "bg-red-400",    label: "Rejected" },
  };
  const { cls, label } = map[status] ?? { cls: "bg-zinc-400", label: status };
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`h-1.5 w-1.5 rounded-full ${cls}`} />
      <span className="text-xs text-muted-foreground">{label}</span>
    </span>
  );
}

// ── Balance Adjust Modal ──────────────────────────────────────────────────────

type BalanceMode = "credit" | "debit" | "set";

function AdjustBalanceModal({
  user, onClose, onSuccess,
}: { user: UserRow; onClose: () => void; onSuccess: () => void }) {
  const { toast } = useToast();
  const [mode, setMode]     = useState<BalanceMode>("set");
  const [amount, setAmount] = useState("");
  const [note, setNote]     = useState("");

  const parsed     = parseFloat(amount);
  const validNum   = !isNaN(parsed) && parsed >= 0;
  const validSubmit = validNum && (mode === "set" ? parsed >= 0 : parsed > 0);

  const newBalance =
    mode === "credit" ? user.balance + parsed :
    mode === "debit"  ? user.balance - parsed :
    parsed;

  const quickAmounts: number[] =
    mode === "set" ? [100, 500, 1000, 2500, 5000, 10000] :
                     [10, 50, 100, 500, 1000];

  const adjustMut = useMutation({
    mutationFn: ({ md, amt, nt }: { md: BalanceMode; amt: number; nt: string }) => {
      if (md === "set") {
        return apiFetch(`/api/admin/users/${user.id}/balance/set`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ targetAmount: amt, note: nt }),
        });
      }
      return apiFetch(`/api/admin/users/${user.id}/balance/adjust`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ direction: md, amount: amt, note: nt }),
      });
    },
    onSuccess: () => {
      const label = user.firstName ?? user.email ?? user.id.slice(0, 8);
      const desc =
        mode === "set"    ? `Balance set to $${parsed.toFixed(2)} for ${label}.` :
        mode === "credit" ? `$${parsed.toFixed(2)} credited to ${label}.` :
                            `$${parsed.toFixed(2)} debited from ${label}.`;
      toast({ title: mode === "set" ? "Balance updated" : mode === "credit" ? "Balance credited" : "Balance debited", description: desc });
      onSuccess();
      onClose();
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const modeConfig = {
    credit: { label: "Credit",  Icon: Plus,  active: "bg-emerald-500/15 border-emerald-500/50 text-emerald-400", btn: "bg-emerald-600 hover:bg-emerald-500" },
    debit:  { label: "Debit",   Icon: Minus, active: "bg-red-500/15 border-red-500/50 text-red-400",             btn: "bg-red-600 hover:bg-red-500" },
    set:    { label: "Set To",  Icon: Edit3, active: "bg-blue-500/15 border-blue-500/50 text-blue-400",          btn: "bg-blue-600 hover:bg-blue-500" },
  } as const;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-4" onClick={onClose}>
      <div className="w-full max-w-sm bg-card border border-border rounded-2xl overflow-hidden shadow-2xl" onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <div className="flex items-center gap-2">
            <Edit3 className="h-4 w-4 text-primary" />
            <span className="font-bold text-sm">Edit Balance</span>
          </div>
          <button onClick={onClose} className="h-7 w-7 rounded-md flex items-center justify-center hover:bg-muted text-muted-foreground hover:text-foreground transition-colors">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-4">
          {/* User info */}
          <div className="flex items-center gap-3 p-3 rounded-lg bg-muted/40 border border-border/50">
            <Avatar user={user} />
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-sm truncate">{[user.firstName, user.lastName].filter(Boolean).join(" ") || "Unknown"}</p>
              <p className="text-xs text-muted-foreground truncate">{user.email ?? "—"}</p>
              <p className="text-[10px] text-muted-foreground font-mono mt-0.5 truncate">ID: {user.id}</p>
            </div>
            <div className="ml-auto text-right shrink-0">
              <p className="text-xs text-muted-foreground">Balance</p>
              <p className="font-mono font-bold text-sm">${user.balance.toFixed(2)}</p>
            </div>
          </div>

          {/* Mode selector: Set To / Credit / Debit */}
          <div className="grid grid-cols-3 gap-1.5">
            {(["set", "credit", "debit"] as BalanceMode[]).map(m => {
              const { label, Icon, active } = modeConfig[m];
              return (
                <button
                  key={m}
                  onClick={() => { setMode(m); setAmount(""); }}
                  className={`flex items-center justify-center gap-1.5 py-2 rounded-lg border text-xs font-semibold transition-all ${mode === m ? active : "border-border text-muted-foreground hover:border-border/80 hover:text-foreground"}`}>
                  <Icon className="h-3.5 w-3.5" />{label}
                </button>
              );
            })}
          </div>

          {mode === "set" && (
            <p className="text-[11px] text-muted-foreground bg-muted/40 rounded-lg px-3 py-2 border border-border/50">
              Sets the exact account balance. An adjustment transaction will be created automatically for the difference.
            </p>
          )}

          {/* Amount input */}
          <div>
            <label className="block text-xs text-muted-foreground mb-1.5 font-medium">
              {mode === "set" ? "Target Balance (USD)" : "Amount (USD)"}
            </label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm font-medium">$</span>
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder="0.00"
                value={amount}
                onChange={e => setAmount(e.target.value)}
                className="w-full pl-7 pr-3 py-2.5 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary font-mono"
              />
            </div>
            <div className="flex gap-1.5 mt-2 flex-wrap">
              {quickAmounts.map(v => (
                <button key={v} onClick={() => setAmount(v.toString())}
                  className="text-xs px-2.5 py-1 rounded-md border border-border text-muted-foreground hover:text-foreground hover:border-primary/50 transition-colors font-mono">
                  ${v.toLocaleString()}
                </button>
              ))}
            </div>
          </div>

          {/* Note */}
          <div>
            <label className="block text-xs text-muted-foreground mb-1.5 font-medium">Note (optional)</label>
            <input
              type="text"
              placeholder={mode === "set" ? "e.g. Deposit received via USDT TRC20" : "Reason for adjustment…"}
              value={note}
              onChange={e => setNote(e.target.value)}
              className="w-full px-3 py-2.5 rounded-lg border border-border bg-background text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary"
            />
          </div>

          {/* Live preview */}
          {validNum && (
            <div className={`rounded-lg p-3 border text-sm flex items-center justify-between ${
              mode === "credit" ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400" :
              mode === "debit"  ? "bg-red-500/10 border-red-500/30 text-red-400" :
                                  "bg-blue-500/10 border-blue-500/30 text-blue-400"
            }`}>
              <span className="text-xs opacity-80">New balance</span>
              <span className="font-mono font-bold text-base">${newBalance.toFixed(2)}</span>
            </div>
          )}

          {/* Submit */}
          <button
            disabled={!validSubmit || adjustMut.isPending}
            onClick={() => adjustMut.mutate({ md: mode, amt: parsed, nt: note })}
            className={`w-full py-3 rounded-lg font-semibold text-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed text-white ${modeConfig[mode].btn}`}>
            {adjustMut.isPending
              ? "Processing…"
              : mode === "set"
                ? `Set Balance to $${validNum ? parsed.toFixed(2) : "0.00"}`
                : `${mode === "credit" ? "Credit" : "Debit"} $${validNum ? parsed.toFixed(2) : "0.00"}`}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Trade History Panel ───────────────────────────────────────────────────────

function TradeHistoryPanel({
  user, onClose,
}: { user: UserRow; onClose: () => void }) {
  const [tab, setTab] = useState<"trades" | "transactions">("trades");

  const { data: trades, isLoading: tradesLoading } = useQuery<Trade[]>({
    queryKey: ["admin-user-trades", user.id],
    queryFn: () => apiFetch<Trade[]>(`/api/admin/users/${user.id}/trades`),
  });

  const { data: txs, isLoading: txsLoading } = useQuery<Tx[]>({
    queryKey: ["admin-user-transactions", user.id],
    queryFn: () => apiFetch<Tx[]>(`/api/admin/users/${user.id}/transactions`),
  });

  const totalPnl  = trades ? +trades.reduce((s, t) => s + t.pnl, 0).toFixed(2) : 0;
  const openCount = trades?.filter(t => t.status === "open").length ?? 0;

  return (
    <div className="fixed inset-0 z-50 flex items-stretch sm:items-end justify-end" onClick={onClose}>
      <div
        className="w-full sm:max-w-md h-full sm:h-[92vh] sm:rounded-tl-2xl bg-card border-l border-border shadow-2xl flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}>

        {/* Header */}
        <div className="flex items-center gap-3 px-4 py-4 border-b border-border shrink-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <History className="h-4 w-4 text-primary shrink-0" />
            <div className="min-w-0">
              <p className="font-bold text-sm truncate">{[user.firstName, user.lastName].filter(Boolean).join(" ") || "Unknown"}</p>
              <p className="text-xs text-muted-foreground truncate">{user.email ?? user.id}</p>
            </div>
          </div>
          <div className="text-right shrink-0">
            <p className="text-xs text-muted-foreground">Balance</p>
            <p className="font-mono font-bold text-sm text-primary">${user.balance.toFixed(2)}</p>
          </div>
          <button onClick={onClose} className="ml-2 h-8 w-8 rounded-lg flex items-center justify-center hover:bg-muted text-muted-foreground hover:text-foreground transition-colors shrink-0">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-3 gap-px bg-border border-b border-border shrink-0">
          {[
            { label: "Open", value: openCount, cls: "text-yellow-400" },
            { label: "Total PnL", value: <PnlBadge value={totalPnl} />, cls: "" },
            { label: "Trades", value: trades?.length ?? "—", cls: "text-foreground" },
          ].map(s => (
            <div key={s.label} className="bg-muted/20 px-3 py-2.5 text-center">
              <p className="text-xs text-muted-foreground">{s.label}</p>
              <p className={`font-bold text-sm mt-0.5 ${s.cls}`}>{s.value}</p>
            </div>
          ))}
        </div>

        {/* Tab switcher */}
        <div className="flex gap-1 p-2 bg-muted/30 border-b border-border shrink-0">
          <button onClick={() => setTab("trades")}
            className={`flex-1 py-1.5 rounded-md text-xs font-medium transition-colors ${tab === "trades" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>
            Trades {trades ? `(${trades.length})` : ""}
          </button>
          <button onClick={() => setTab("transactions")}
            className={`flex-1 py-1.5 rounded-md text-xs font-medium transition-colors ${tab === "transactions" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>
            Deposits/Withdrawals {txs ? `(${txs.length})` : ""}
          </button>
        </div>

        {/* Scrollable content */}
        <div className="flex-1 overflow-y-auto">
          {tab === "trades" ? (
            tradesLoading ? (
              <div className="flex items-center justify-center h-40 text-muted-foreground text-sm">Loading trades…</div>
            ) : !trades?.length ? (
              <div className="flex flex-col items-center justify-center h-40 text-muted-foreground gap-2">
                <BarChart3 className="h-8 w-8 opacity-30" />
                <p className="text-sm">No trades yet</p>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {trades.map(t => (
                  <div key={t.id} className="px-4 py-3 hover:bg-muted/20 transition-colors">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${t.type === "buy" ? "bg-emerald-500/15 text-emerald-400" : "bg-red-500/15 text-red-400"}`}>
                          {t.type}
                        </span>
                        <span className="font-mono text-sm font-bold">{t.symbol}</span>
                        <span className="text-xs text-muted-foreground">{t.lots} lots</span>
                      </div>
                      <div className="text-right">
                        <PnlBadge value={t.pnl} />
                        <p className="text-[10px] text-muted-foreground mt-0.5">
                          comm: ${t.commission.toFixed(2)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 mt-1.5">
                      <span className="text-xs text-muted-foreground font-mono">
                        Open: {t.openPrice.toFixed(2)}
                        {t.closePrice ? ` → ${t.closePrice.toFixed(2)}` : ""}
                      </span>
                      <StatusDot status={t.status} />
                    </div>
                    <p className="text-[10px] text-muted-foreground mt-1">
                      {format(new Date(t.openedAt), "MMM d, yyyy HH:mm")}
                      {t.closedAt ? ` → ${format(new Date(t.closedAt), "HH:mm")}` : ""}
                    </p>
                  </div>
                ))}
              </div>
            )
          ) : (
            txsLoading ? (
              <div className="flex items-center justify-center h-40 text-muted-foreground text-sm">Loading…</div>
            ) : !txs?.length ? (
              <div className="flex flex-col items-center justify-center h-40 text-muted-foreground gap-2">
                <DollarSign className="h-8 w-8 opacity-30" />
                <p className="text-sm">No transactions yet</p>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {txs.map(tx => (
                  <div key={tx.id} className="px-4 py-3 hover:bg-muted/20 transition-colors">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${tx.type === "deposit" ? "bg-emerald-500/15 text-emerald-400" : "bg-red-500/15 text-red-400"}`}>
                          {tx.type}
                        </span>
                        <span className="text-xs text-muted-foreground capitalize">{tx.method.replace(/_/g, " ")}</span>
                      </div>
                      <div className="text-right">
                        <p className={`font-mono text-sm font-bold ${tx.type === "deposit" ? "text-emerald-400" : "text-red-400"}`}>
                          {tx.type === "deposit" ? "+" : "−"}${tx.amount.toFixed(2)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 mt-1">
                      <StatusDot status={tx.status} />
                      {tx.note && <span className="text-[10px] text-muted-foreground truncate">{tx.note}</span>}
                    </div>
                    <p className="text-[10px] text-muted-foreground mt-1">
                      {format(new Date(tx.createdAt), "MMM d, yyyy HH:mm")}
                    </p>
                  </div>
                ))}
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}

// ── Main Page ─────────────────────────────────────────────────────────────────

export default function AdminUsers() {
  const { logout } = useAuth();
  const { toast }  = useToast();
  const qc         = useQueryClient();

  const [search, setSearch]     = useState("");
  const [adjustUser, setAdjustUser] = useState<UserRow | null>(null);
  const [historyUser, setHistoryUser] = useState<UserRow | null>(null);
  const [sortBy, setSortBy]     = useState<"name" | "balance" | "trades">("balance");
  const [sortDir, setSortDir]   = useState<"asc" | "desc">("desc");

  const { data: check, isLoading: checkLoading } = useQuery<AdminCheck>({
    queryKey: ["admin-check"],
    queryFn: () => apiFetch<AdminCheck>("/api/admin/check"),
    retry: false,
  });

  const { data: users, isLoading: usersLoading, refetch } = useQuery<UserRow[]>({
    queryKey: ["admin-users", search],
    queryFn: () => apiFetch<UserRow[]>(`/api/admin/users${search ? `?search=${encodeURIComponent(search)}` : ""}`),
    enabled: check?.isAdmin === true,
    refetchInterval: 30_000,
  });

  // Client-side sort
  const sorted = [...(users ?? [])].sort((a, b) => {
    let cmp = 0;
    if (sortBy === "name") {
      const na = [a.firstName, a.lastName].filter(Boolean).join(" ") || a.email || a.id;
      const nb = [b.firstName, b.lastName].filter(Boolean).join(" ") || b.email || b.id;
      cmp = na.localeCompare(nb);
    } else if (sortBy === "balance") {
      cmp = a.balance - b.balance;
    } else {
      cmp = a.totalTrades - b.totalTrades;
    }
    return sortDir === "asc" ? cmp : -cmp;
  });

  function toggleSort(col: typeof sortBy) {
    if (sortBy === col) setSortDir(d => d === "asc" ? "desc" : "asc");
    else { setSortBy(col); setSortDir("desc"); }
  }

  function SortBtn({ col, label }: { col: typeof sortBy; label: string }) {
    const active = sortBy === col;
    return (
      <button onClick={() => toggleSort(col)}
        className={`flex items-center gap-1 text-xs font-medium transition-colors ${active ? "text-primary" : "text-muted-foreground hover:text-foreground"}`}>
        {label}
        <ArrowUpDown className={`h-3 w-3 ${active ? "opacity-100" : "opacity-40"}`} />
      </button>
    );
  }

  // ── Loading / access denied ──────────────────────────────────────────────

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
        <div>
          <h1 className="text-xl font-bold">Access Denied</h1>
          <p className="text-muted-foreground text-sm mt-2">Administrators only.</p>
        </div>
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-primary hover:underline">
          <ArrowLeft className="h-4 w-4" />Back to Dashboard
        </Link>
      </div>
    </div>
  );

  // ── Main render ──────────────────────────────────────────────────────────

  const totalBalance = sorted.reduce((s, u) => s + u.balance, 0);
  const totalTrades  = sorted.reduce((s, u) => s + u.totalTrades, 0);

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Modals */}
      {adjustUser  && <AdjustBalanceModal user={adjustUser} onClose={() => setAdjustUser(null)} onSuccess={() => qc.invalidateQueries({ queryKey: ["admin-users"] })} />}
      {historyUser && <TradeHistoryPanel  user={historyUser} onClose={() => setHistoryUser(null)} />}

      {/* Header */}
      <header className="h-14 flex items-center justify-between px-4 sm:px-6 border-b border-border bg-card shrink-0">
        <div className="flex items-center gap-2 sm:gap-3">
          <TrendingUp className="h-5 w-5 text-primary" />
          <span className="font-bold tracking-tight text-sm sm:text-base">Nova<span className="text-primary">Trade</span></span>
          <span className="text-muted-foreground text-xs sm:text-sm">/ Admin</span>
        </div>
        <div className="flex items-center gap-2 sm:gap-4">
          <nav className="flex items-center gap-1 sm:gap-2">
            <Link href="/admin/transactions"
              className="text-xs sm:text-sm text-muted-foreground hover:text-foreground px-2 py-1 rounded hover:bg-muted transition-colors">
              Transactions
            </Link>
            <span className="text-xs sm:text-sm font-semibold text-primary px-2 py-1 rounded bg-primary/10">
              Users
            </span>
            <Link href="/admin/kyc"
              className="text-xs sm:text-sm text-muted-foreground hover:text-foreground px-2 py-1 rounded hover:bg-muted transition-colors">
              KYC
            </Link>
          </nav>
          <div className="w-px h-4 bg-border hidden sm:block" />
          <Link href="/" className="flex items-center gap-1 text-xs sm:text-sm text-muted-foreground hover:text-foreground transition-colors">
            <ArrowLeft className="h-3.5 w-3.5 sm:h-4 sm:w-4" /><span className="hidden sm:inline">Dashboard</span>
          </Link>
          <button onClick={logout} className="flex items-center gap-1 text-xs sm:text-sm text-muted-foreground hover:text-destructive transition-colors">
            <LogOut className="h-3.5 w-3.5 sm:h-4 sm:w-4" /><span className="hidden sm:inline">Logout</span>
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Page title + refresh */}
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold flex items-center gap-2">
              <Users className="h-6 w-6 text-primary" />User Management
            </h1>
            <p className="text-muted-foreground text-xs sm:text-sm mt-1">
              View balances, edit funds, and inspect trade activity per user.
            </p>
          </div>
          <button onClick={() => void refetch()}
            className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground border border-border rounded-md px-2.5 py-1.5 hover:bg-accent transition-colors shrink-0">
            <RefreshCw className="h-3 w-3" />Refresh
          </button>
        </div>

        {/* Summary stats */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: "Total Users",   value: sorted.length,               cls: "text-foreground",    icon: <Users className="h-4 w-4" /> },
            { label: "Total Balance", value: `$${totalBalance.toFixed(2)}`, cls: "text-primary",     icon: <DollarSign className="h-4 w-4" /> },
            { label: "Total Trades",  value: totalTrades,                  cls: "text-foreground",   icon: <BarChart3 className="h-4 w-4" /> },
            { label: "Active Now",    value: sorted.filter(u => u.openTrades > 0).length, cls: "text-yellow-400", icon: <Activity className="h-4 w-4" /> },
          ].map(s => (
            <div key={s.label} className="bg-card border border-border rounded-lg p-3 sm:p-4">
              <div className={`flex items-center gap-1.5 text-xs text-muted-foreground mb-1 ${s.cls}`}>
                {s.icon}<span className="truncate">{s.label}</span>
              </div>
              <p className={`text-xl sm:text-2xl font-bold font-mono ${s.cls}`}>{usersLoading ? "—" : s.value}</p>
            </div>
          ))}
        </div>

        {/* Search */}
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
          <input
            type="text"
            placeholder="Search by name, email or user ID…"
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="w-full pl-9 pr-4 py-2.5 rounded-lg border border-border bg-card text-sm focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary placeholder:text-muted-foreground"
          />
          {search && (
            <button onClick={() => setSearch("")} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Sort bar (desktop) */}
        <div className="hidden sm:flex items-center gap-4 text-xs text-muted-foreground px-1">
          <span className="font-medium">Sort by:</span>
          <SortBtn col="name"    label="Name" />
          <SortBtn col="balance" label="Balance" />
          <SortBtn col="trades"  label="Trades" />
          {search && <span className="ml-auto text-muted-foreground">{sorted.length} result{sorted.length !== 1 ? "s" : ""}</span>}
        </div>

        {/* User list */}
        {usersLoading ? (
          <div className="space-y-3">
            {[1, 2, 3].map(i => (
              <div key={i} className="bg-card border border-border rounded-xl p-4 h-24 animate-pulse" />
            ))}
          </div>
        ) : sorted.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-muted-foreground gap-3">
            <Users className="h-12 w-12 opacity-20" />
            <p className="text-sm">{search ? "No users match your search." : "No registered users yet."}</p>
          </div>
        ) : (
          <div className="space-y-3">
            {sorted.map(u => {
              const name   = [u.firstName, u.lastName].filter(Boolean).join(" ") || "Unknown";
              const isPos  = u.realizedPnl > 0;
              const isNeg  = u.realizedPnl < 0;

              return (
                <div key={u.id} className="bg-card border border-border rounded-xl p-4 hover:border-primary/40 transition-colors">
                  {/* Row: avatar + info + balance */}
                  <div className="flex items-start gap-3">
                    <Avatar user={u} />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline gap-2 flex-wrap">
                        <p className="font-semibold text-sm leading-tight truncate">{name}</p>
                        {u.openTrades > 0 && (
                          <span className="text-[10px] font-bold text-yellow-400 bg-yellow-500/10 border border-yellow-500/30 px-1.5 py-0.5 rounded-full">
                            {u.openTrades} live
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5 truncate">{u.email ?? u.id}</p>
                      <p className="text-[10px] text-muted-foreground mt-0.5">
                        Joined {format(new Date(u.createdAt), "MMM d, yyyy")} · {u.totalTrades} trade{u.totalTrades !== 1 ? "s" : ""}
                      </p>
                    </div>
                    <div className="text-right shrink-0 ml-2">
                      <p className="font-mono font-bold text-lg leading-tight">${u.balance.toFixed(2)}</p>
                      <p className="text-[10px] text-muted-foreground">balance</p>
                    </div>
                  </div>

                  {/* Row 2: PnL chips + actions */}
                  <div className="flex items-center justify-between mt-3 pt-3 border-t border-border/60 gap-2 flex-wrap">
                    <div className="flex items-center gap-3 text-xs flex-wrap">
                      <span className="text-muted-foreground">
                        PnL: <PnlBadge value={u.realizedPnl} />
                      </span>
                      <span className="text-muted-foreground">
                        Comm: <span className="font-mono text-foreground">${u.totalCommissions.toFixed(2)}</span>
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setHistoryUser(u)}
                        className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground border border-border hover:border-primary/50 rounded-lg px-3 py-1.5 transition-colors">
                        <History className="h-3.5 w-3.5" />History
                      </button>
                      <button
                        onClick={() => setAdjustUser(u)}
                        className="flex items-center gap-1.5 text-xs font-semibold text-primary bg-primary/10 hover:bg-primary/20 border border-primary/30 rounded-lg px-3 py-1.5 transition-colors">
                        <Edit3 className="h-3.5 w-3.5" />Edit Balance
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
