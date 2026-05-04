import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { useAuth } from "@workspace/replit-auth-web";
import { format } from "date-fns";
import {
  Activity, ArrowLeft, CheckCircle, XCircle, Clock, AlertCircle,
  Bitcoin, CreditCard, ArrowDownCircle, ArrowUpCircle, RefreshCw, LogOut, ShieldAlert, ImageIcon, Eye,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";

interface AdminCheck {
  isAdmin: boolean;
  userId: string | null;
  configured: boolean;
}

interface Tx {
  id: number;
  type: "deposit" | "withdrawal";
  method: "crypto_trc20" | "card_visa" | "card_mastercard";
  amount: number;
  currency: string;
  status: "pending" | "completed" | "failed" | "cancelled";
  address: string | null;
  cardLast4: string | null;
  note: string | null;
  screenshotUrl: string | null;
  createdAt: string;
  updatedAt: string;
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
  return <span className="flex items-center gap-1 text-orange-400"><CreditCard className="h-3.5 w-3.5" />Mastercard</span>;
}

// ── Screenshot lightbox ───────────────────────────────────────────────────────
function ScreenshotModal({ url, onClose }: { url: string; onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="relative max-w-3xl w-full bg-card border border-border rounded-xl overflow-hidden shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <ImageIcon className="h-4 w-4 text-primary" />
            Payment Screenshot
          </div>
          <button
            onClick={onClose}
            className="h-7 w-7 rounded-md flex items-center justify-center hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"
          >
            <XCircle className="h-4 w-4" />
          </button>
        </div>
        <div className="p-4 bg-muted/20">
          <img
            src={url}
            alt="Payment screenshot"
            className="w-full max-h-[70vh] object-contain rounded-lg"
          />
        </div>
        <div className="px-4 py-3 border-t border-border flex justify-between items-center">
          <p className="text-xs text-muted-foreground">Verify this matches the on-chain transaction before approving.</p>
          <a
            href={url}
            download="payment-screenshot.png"
            className="text-xs text-primary hover:underline"
          >
            Download
          </a>
        </div>
      </div>
    </div>
  );
}

type FilterStatus = "all" | "pending" | "completed" | "cancelled";

export default function AdminTransactions() {
  const { logout } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [filter, setFilter] = useState<FilterStatus>("pending");
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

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

  const approveMutation = useMutation({
    mutationFn: (id: number) => apiFetch<Tx>(`/api/admin/transactions/${id}/approve`, { method: "POST" }),
    onSuccess: (tx) => {
      toast({ title: "Approved ✓", description: `${tx.type === "deposit" ? "Deposit" : "Withdrawal"} #${tx.id} approved — wallet updated.` });
      qc.invalidateQueries({ queryKey: ["admin-transactions"] });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const rejectMutation = useMutation({
    mutationFn: (id: number) => apiFetch<Tx>(`/api/admin/transactions/${id}/reject`, { method: "POST" }),
    onSuccess: (tx) => {
      toast({ title: "Rejected", description: `Transaction #${tx.id} has been rejected.` });
      qc.invalidateQueries({ queryKey: ["admin-transactions"] });
    },
    onError: (e: Error) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const filtered = txs?.filter(tx =>
    filter === "all" ? true :
    filter === "cancelled" ? tx.status === "cancelled" || tx.status === "failed" :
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

  if (checkLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="h-8 w-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!check?.isAdmin) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-card border border-border rounded-xl p-8 text-center space-y-5">
          <div className="flex justify-center">
            <div className="h-16 w-16 rounded-full bg-destructive/10 flex items-center justify-center">
              <ShieldAlert className="h-8 w-8 text-destructive" />
            </div>
          </div>
          <div>
            <h1 className="text-xl font-bold">Access Denied</h1>
            <p className="text-muted-foreground text-sm mt-2">This page is restricted to administrators only.</p>
          </div>
          {check?.userId && (
            <div className="rounded-lg bg-muted/50 border border-border p-4 text-left space-y-2">
              <p className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">Your User ID</p>
              <code className="text-sm font-mono text-foreground break-all">{check.userId}</code>
              <p className="text-xs text-muted-foreground">
                {check.configured
                  ? "Your ID does not match the configured admin."
                  : "Set this as the ADMIN_USER_ID environment variable to gain admin access."}
              </p>
            </div>
          )}
          <Link href="/" className="inline-flex items-center gap-2 text-sm text-primary hover:underline">
            <ArrowLeft className="h-4 w-4" />Back to Dashboard
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Lightbox */}
      {lightboxUrl && <ScreenshotModal url={lightboxUrl} onClose={() => setLightboxUrl(null)} />}

      {/* Top bar */}
      <header className="h-14 flex items-center justify-between px-6 border-b border-border bg-card">
        <div className="flex items-center gap-3">
          <Activity className="h-5 w-5 text-primary" />
          <span className="font-bold tracking-tight">TRADE PRO</span>
          <span className="text-muted-foreground text-sm">/ Admin</span>
        </div>
        <div className="flex items-center gap-4">
          <span className="text-xs text-muted-foreground hidden sm:inline">
            Logged in as <span className="font-mono text-foreground">{check.userId}</span>
          </span>
          <Link href="/" className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors">
            <ArrowLeft className="h-4 w-4" />Dashboard
          </Link>
          <button onClick={logout} className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-destructive transition-colors">
            <LogOut className="h-4 w-4" />Logout
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-6 space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold">Transaction Management</h1>
            <p className="text-muted-foreground text-sm mt-1">Review payment screenshots, verify on-chain, then approve or reject</p>
          </div>
          <button onClick={() => refetch()}
            className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground border border-border rounded-md px-3 py-1.5 hover:bg-accent transition-colors">
            <RefreshCw className="h-3.5 w-3.5" />Refresh
          </button>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            { label: "Total Transactions", value: counts.all,       sub: "all time",                       cls: "text-foreground" },
            { label: "Pending Review",     value: counts.pending,   sub: `$${totalPending.toFixed(2)} awaiting`, cls: "text-yellow-400" },
            { label: "Completed",          value: counts.completed, sub: `$${totalCompleted.toFixed(2)} processed`, cls: "text-emerald-400" },
            { label: "Rejected",           value: counts.cancelled, sub: "cancelled or failed",             cls: "text-zinc-400" },
          ].map(s => (
            <div key={s.label} className="bg-card border border-border rounded-lg p-4">
              <p className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">{s.label}</p>
              <p className={`text-2xl font-bold mt-1 ${s.cls}`}>{txsLoading ? "—" : s.value}</p>
              <p className="text-xs text-muted-foreground mt-0.5">{s.sub}</p>
            </div>
          ))}
        </div>

        {/* Filter tabs */}
        <div className="flex gap-1 p-1 bg-muted rounded-lg w-fit">
          {(["all", "pending", "completed", "cancelled"] as FilterStatus[]).map(f => (
            <button key={f} onClick={() => setFilter(f)}
              className={`px-4 py-1.5 rounded-md text-sm font-medium capitalize transition-colors ${
                filter === f ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {f === "cancelled" ? "Rejected" : f.charAt(0).toUpperCase() + f.slice(1)}
              {f !== "all" && <span className="ml-1.5 text-xs opacity-60">{counts[f]}</span>}
            </button>
          ))}
        </div>

        {/* Table */}
        <div className="bg-card border border-border rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs text-muted-foreground bg-muted/50 border-b border-border">
                <tr>
                  <th className="px-4 py-3 font-medium">ID</th>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Type</th>
                  <th className="px-4 py-3 font-medium">Method</th>
                  <th className="px-4 py-3 font-medium">Details</th>
                  <th className="px-4 py-3 font-medium">Screenshot</th>
                  <th className="px-4 py-3 font-medium text-right">Amount</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {txsLoading ? (
                  <tr><td colSpan={9} className="p-8 text-center text-muted-foreground">Loading transactions…</td></tr>
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-12 text-center text-muted-foreground">
                      <p className="text-base font-medium">No {filter !== "all" ? filter : ""} transactions</p>
                      <p className="text-sm mt-1">Nothing to display for this filter.</p>
                    </td>
                  </tr>
                ) : (
                  filtered.map(tx => {
                    const isPending = tx.status === "pending";
                    const isWorking = approveMutation.isPending || rejectMutation.isPending;
                    return (
                      <tr key={tx.id} className={`hover:bg-muted/30 transition-colors ${isPending ? "bg-yellow-500/[0.03]" : ""}`}>
                        <td className="px-4 py-3 font-mono text-muted-foreground text-xs">#{tx.id}</td>
                        <td className="px-4 py-3 font-mono text-muted-foreground text-xs whitespace-nowrap">
                          {format(new Date(tx.createdAt), "MMM d, HH:mm:ss")}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex items-center gap-1 text-xs font-bold uppercase ${
                            tx.type === "deposit" ? "text-emerald-400" : "text-red-400"
                          }`}>
                            {tx.type === "deposit"
                              ? <ArrowDownCircle className="h-3.5 w-3.5" />
                              : <ArrowUpCircle className="h-3.5 w-3.5" />}
                            {tx.type}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs"><MethodLabel method={tx.method} /></td>
                        <td className="px-4 py-3 text-xs text-muted-foreground font-mono max-w-[160px] truncate"
                          title={tx.address ?? tx.note ?? undefined}>
                          {tx.address
                            ? tx.address
                            : tx.cardLast4
                            ? `Card ···· ${tx.cardLast4}`
                            : tx.note ?? "—"}
                        </td>

                        {/* Screenshot cell */}
                        <td className="px-4 py-3">
                          {tx.screenshotUrl ? (
                            <button
                              onClick={() => setLightboxUrl(tx.screenshotUrl!)}
                              className="group flex items-center gap-1.5"
                              title="View payment screenshot"
                            >
                              <img
                                src={tx.screenshotUrl}
                                alt="screenshot"
                                className="h-9 w-14 object-cover rounded border border-border group-hover:border-primary transition-colors"
                              />
                              <Eye className="h-3.5 w-3.5 text-muted-foreground group-hover:text-primary transition-colors" />
                            </button>
                          ) : (
                            <span className="text-xs text-muted-foreground italic">—</span>
                          )}
                        </td>

                        <td className={`px-4 py-3 font-mono font-bold text-right ${
                          tx.type === "deposit" ? "text-emerald-400" : "text-red-400"
                        }`}>
                          {tx.type === "deposit" ? "+" : "-"}${tx.amount.toFixed(2)}{" "}
                          <span className="text-muted-foreground font-normal text-xs">{tx.currency}</span>
                        </td>
                        <td className="px-4 py-3"><StatusBadge status={tx.status} /></td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-center gap-2">
                            {isPending ? (
                              <>
                                <button
                                  disabled={isWorking}
                                  onClick={() => approveMutation.mutate(tx.id)}
                                  className="flex items-center gap-1 px-3 py-1 rounded-md bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-xs font-semibold hover:bg-emerald-500/20 disabled:opacity-40 transition-colors"
                                >
                                  <CheckCircle className="h-3 w-3" />Approve
                                </button>
                                <button
                                  disabled={isWorking}
                                  onClick={() => rejectMutation.mutate(tx.id)}
                                  className="flex items-center gap-1 px-3 py-1 rounded-md bg-red-500/10 text-red-400 border border-red-500/30 text-xs font-semibold hover:bg-red-500/20 disabled:opacity-40 transition-colors"
                                >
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
            <div className="px-4 py-3 border-t border-border bg-muted/20 text-xs text-muted-foreground flex items-center justify-between">
              <span>Click a screenshot thumbnail to view full-size. Approving credits the wallet instantly.</span>
              <span className="font-mono">Auto-refresh every 10s</span>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
