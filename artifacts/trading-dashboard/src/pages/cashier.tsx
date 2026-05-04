import { useState, useEffect, useRef } from "react";
import { Copy, CheckCheck, Wallet, CreditCard, Bitcoin, ArrowDownCircle, ArrowUpCircle, Clock, CheckCircle, XCircle, AlertCircle, Upload, ImageIcon, X, Info } from "lucide-react";
import { useGetTransactions, getGetTransactionsQueryKey } from "@workspace/api-client-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";

const DEPOSIT_ADDRESS = "TDyFCozZakn6mzLwqHidQQmUv53HT77XVB";
const TX_FEE = 1.00;
const MIN_DEPOSIT = 10;
const MIN_WITHDRAW = 10;

type Tab = "deposit" | "withdraw" | "history";
type DepositMethod = "crypto_trc20" | "card_visa" | "card_mastercard";

// ── Shared helpers ────────────────────────────────────────────────────────────
function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { icon: React.ReactNode; label: string; cls: string }> = {
    pending:   { icon: <Clock className="h-3 w-3" />,       label: "Pending",   cls: "bg-yellow-500/10 text-yellow-400" },
    completed: { icon: <CheckCircle className="h-3 w-3" />, label: "Completed", cls: "bg-success/10 text-success" },
    failed:    { icon: <XCircle className="h-3 w-3" />,     label: "Failed",    cls: "bg-destructive/10 text-destructive" },
    cancelled: { icon: <AlertCircle className="h-3 w-3" />, label: "Cancelled", cls: "bg-muted text-muted-foreground" },
  };
  const { icon, label, cls } = map[status] ?? map.pending;
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${cls}`}>
      {icon}{label}
    </span>
  );
}

function MethodLabel({ method }: { method: string }) {
  if (method === "crypto_trc20") return <span className="flex items-center gap-1"><Bitcoin className="h-3 w-3" />USDT TRC20</span>;
  if (method === "card_visa")    return <span className="flex items-center gap-1"><CreditCard className="h-3 w-3" />Visa</span>;
  return <span className="flex items-center gap-1"><CreditCard className="h-3 w-3" />Mastercard</span>;
}

function CopyButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      onClick={() => { navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
      className="p-1.5 rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"
      title="Copy to clipboard"
    >
      {copied ? <CheckCheck className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
    </button>
  );
}

// ── Fee info pill ─────────────────────────────────────────────────────────────
function FeeNote({ type, amount }: { type: "deposit" | "withdraw"; amount: number }) {
  const net = type === "deposit" ? amount - TX_FEE : amount;
  const total = type === "deposit" ? amount : amount + TX_FEE;
  return (
    <div className="flex items-start gap-2 rounded-md bg-primary/5 border border-primary/15 px-3 py-2 text-xs text-muted-foreground">
      <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-primary" />
      <span>
        Processing fee: <span className="font-semibold text-foreground">${TX_FEE.toFixed(2)}</span>
        {type === "deposit"
          ? <> — You'll receive <span className="font-semibold text-success">${net.toFixed(2)}</span> after fee.</>
          : <> — Total deducted from balance: <span className="font-semibold text-destructive">${total.toFixed(2)}</span> (locked immediately).</>
        }
      </span>
    </div>
  );
}

// ── Screenshot picker ─────────────────────────────────────────────────────────
function ScreenshotPicker({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  const handleFile = (file: File) => {
    if (!file.type.startsWith("image/")) { toast({ title: "Invalid file", description: "Please select an image.", variant: "destructive" }); return; }
    if (file.size > 6 * 1024 * 1024) { toast({ title: "File too large", description: "Max 6 MB.", variant: "destructive" }); return; }
    const reader = new FileReader();
    reader.onload = (e) => onChange(e.target?.result as string);
    reader.readAsDataURL(file);
  };

  return (
    <div>
      <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">
        Payment Screenshot <span className="text-yellow-400 normal-case font-normal">(required)</span>
      </label>
      {value ? (
        <div className="mt-1.5 relative rounded-lg overflow-hidden border border-border">
          <img src={value} alt="screenshot" className="w-full max-h-56 object-contain bg-muted/30" />
          <button onClick={() => onChange(null)}
            className="absolute top-2 right-2 h-7 w-7 rounded-full bg-background/90 border border-border flex items-center justify-center hover:bg-destructive/10 hover:text-destructive transition-colors">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <div
          onClick={() => inputRef.current?.click()}
          onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) handleFile(f); }}
          onDragOver={(e) => e.preventDefault()}
          className="mt-1.5 border-2 border-dashed border-border rounded-lg p-6 flex flex-col items-center gap-2 cursor-pointer hover:border-primary/50 hover:bg-primary/3 transition-colors"
        >
          <Upload className="h-7 w-7 text-muted-foreground" />
          <p className="text-sm text-muted-foreground text-center">Drop screenshot or <span className="text-primary font-medium">browse</span></p>
          <p className="text-xs text-muted-foreground">PNG, JPG, WEBP · Max 6 MB</p>
        </div>
      )}
      <input ref={inputRef} type="file" accept="image/*" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }} />
    </div>
  );
}

// ── Deposit Tab ───────────────────────────────────────────────────────────────
function DepositTab() {
  const [method, setMethod] = useState<DepositMethod>("crypto_trc20");
  const [amount, setAmount] = useState("");
  const [screenshot, setScreenshot] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const { toast } = useToast();
  const qc = useQueryClient();

  const parsedAmount = parseFloat(amount) || 0;
  const isValidAmount = parsedAmount >= MIN_DEPOSIT;

  const submitDeposit = async (body: Record<string, unknown>) => {
    setSubmitting(true);
    try {
      const res = await fetch("/api/transactions/deposit", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed");
      return data;
    } finally {
      setSubmitting(false);
    }
  };

  const handleCryptoDeposit = async () => {
    if (!isValidAmount) { toast({ title: "Invalid amount", description: `Min $${MIN_DEPOSIT} USDT.`, variant: "destructive" }); return; }
    if (!screenshot) { toast({ title: "Screenshot required", description: "Attach a payment screenshot.", variant: "destructive" }); return; }
    try {
      await submitDeposit({ method: "crypto_trc20", amount: parsedAmount, address: DEPOSIT_ADDRESS, screenshotUrl: screenshot, note: "Manual USDT TRC20 deposit" });
      toast({ title: "Deposit Submitted", description: `$${parsedAmount.toFixed(2)} USDT pending. You'll receive $${(parsedAmount - TX_FEE).toFixed(2)} after the $${TX_FEE} fee once approved.` });
      qc.invalidateQueries({ queryKey: getGetTransactionsQueryKey() });
      setAmount(""); setScreenshot(null);
    } catch (e: unknown) {
      toast({ title: "Error", description: (e as Error).message, variant: "destructive" });
    }
  };

  const handleCardDeposit = async () => {
    if (!isValidAmount) { toast({ title: "Invalid amount", description: `Min $${MIN_DEPOSIT}.`, variant: "destructive" }); return; }
    try {
      await submitDeposit({ method, amount: parsedAmount, note: `Manual ${method === "card_visa" ? "Visa" : "Mastercard"} deposit` });
      toast({ title: "Deposit Requested", description: `$${parsedAmount.toFixed(2)} deposit submitted. You'll receive $${(parsedAmount - TX_FEE).toFixed(2)} after the $${TX_FEE} fee once approved.` });
      qc.invalidateQueries({ queryKey: getGetTransactionsQueryKey() });
      setAmount("");
    } catch (e: unknown) {
      toast({ title: "Error", description: (e as Error).message, variant: "destructive" });
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs text-muted-foreground uppercase font-semibold mb-3 tracking-wider">Select deposit method</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {([
            { id: "crypto_trc20",    label: "USDT / Binance", sub: "TRC20 Network", icon: Bitcoin },
            { id: "card_visa",       label: "Visa",           sub: "Manual review", icon: CreditCard },
            { id: "card_mastercard", label: "Mastercard",     sub: "Manual review", icon: CreditCard },
          ] as { id: DepositMethod; label: string; sub: string; icon: typeof Bitcoin }[]).map(m => (
            <button key={m.id}
              onClick={() => { setMethod(m.id); setAmount(""); setScreenshot(null); }}
              className={`flex items-center gap-3 p-4 rounded-lg border text-left transition-colors ${method === m.id ? "border-primary bg-primary/10 text-primary" : "border-border hover:border-muted-foreground/50"}`}
            >
              <m.icon className="h-5 w-5 shrink-0" />
              <div>
                <p className="text-sm font-semibold">{m.label}</p>
                <p className="text-xs text-muted-foreground">{m.sub}</p>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* ── USDT TRC20 ── */}
      {method === "crypto_trc20" && (
        <div className="rounded-lg border border-border bg-card p-5 space-y-5">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Bitcoin className="h-4 w-4 text-yellow-400" />Manual USDT (TRC20) Deposit
          </div>

          <div className="flex flex-col sm:flex-row gap-4 items-start">
            <div className="shrink-0 rounded-lg overflow-hidden border border-border bg-white p-2 self-center">
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(DEPOSIT_ADDRESS)}&margin=4`}
                alt="USDT TRC20 QR Code" width={150} height={150} className="block"
              />
            </div>
            <div className="flex-1 space-y-3">
              <div className="rounded-md bg-muted/50 border border-border p-3">
                <p className="text-[10px] text-muted-foreground uppercase font-semibold mb-1.5 tracking-wider">Deposit Address (TRC20)</p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 text-xs font-mono break-all text-foreground">{DEPOSIT_ADDRESS}</code>
                  <CopyButton value={DEPOSIT_ADDRESS} />
                </div>
              </div>
              <div className="rounded-md bg-yellow-500/5 border border-yellow-500/20 p-3 text-xs text-yellow-400/80 space-y-0.5">
                <p className="font-semibold text-yellow-400">Important:</p>
                <p>• Send <strong>USDT only</strong> on <strong>TRC20</strong> network</p>
                <p>• Other tokens or networks = permanent loss</p>
                <p>• Min deposit: <strong>${MIN_DEPOSIT} USDT</strong></p>
              </div>
            </div>
          </div>

          <div className="rounded-md bg-muted/30 border border-border p-4 text-xs text-muted-foreground space-y-1.5">
            <p className="font-semibold text-foreground">Steps:</p>
            <p><span className="text-primary font-bold">1.</span> Send USDT (TRC20) to the address above</p>
            <p><span className="text-primary font-bold">2.</span> Take a screenshot of the completed transaction</p>
            <p><span className="text-primary font-bold">3.</span> Enter amount, attach screenshot, and submit</p>
            <p><span className="text-primary font-bold">4.</span> Admin verifies on-chain and credits your account</p>
          </div>

          <div>
            <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">Amount Sent (USDT)</label>
            <input type="number" min={MIN_DEPOSIT} step="0.01" value={amount} onChange={e => setAmount(e.target.value)}
              placeholder={`Min. ${MIN_DEPOSIT}`}
              className="mt-1.5 w-full h-10 rounded-md border border-border bg-muted/50 px-3 font-mono text-sm focus:outline-none focus:border-primary" />
          </div>

          {isValidAmount && <FeeNote type="deposit" amount={parsedAmount} />}

          <ScreenshotPicker value={screenshot} onChange={setScreenshot} />

          <button onClick={handleCryptoDeposit}
            disabled={submitting || !isValidAmount || !screenshot}
            className="w-full h-11 rounded-md bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 disabled:opacity-50 transition-colors flex items-center justify-center gap-2">
            {submitting
              ? <><div className="h-4 w-4 border-2 border-primary-foreground border-t-transparent rounded-full animate-spin" />Submitting…</>
              : <><ImageIcon className="h-4 w-4" />Submit Deposit + Screenshot</>}
          </button>
        </div>
      )}

      {/* ── Card (manual review) ── */}
      {(method === "card_visa" || method === "card_mastercard") && (
        <div className="rounded-lg border border-border bg-card p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <CreditCard className="h-4 w-4 text-primary" />
            {method === "card_visa" ? "Visa" : "Mastercard"} Deposit — Manual Review
          </div>
          <div className="rounded-md bg-muted/30 border border-border p-3 text-xs text-muted-foreground">
            Enter the amount. Our team will contact you with payment instructions and credit your account within 24 hours.
          </div>
          <div>
            <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">Amount (USD)</label>
            <div className="relative mt-1.5">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground font-mono">$</span>
              <input type="number" min={MIN_DEPOSIT} step="0.01" value={amount} onChange={e => setAmount(e.target.value)}
                placeholder={`Min. ${MIN_DEPOSIT}.00`}
                className="w-full h-10 rounded-md border border-border bg-muted/50 pl-7 pr-4 font-mono text-sm focus:outline-none focus:border-primary" />
            </div>
            <div className="flex gap-2 mt-2 flex-wrap">
              {[50, 100, 250, 500, 1000].map(q => (
                <button key={q} onClick={() => setAmount(String(q))}
                  className="text-xs px-3 py-1 rounded-md border border-border hover:border-primary hover:text-primary transition-colors">${q}</button>
              ))}
            </div>
          </div>
          {isValidAmount && <FeeNote type="deposit" amount={parsedAmount} />}
          <button onClick={handleCardDeposit} disabled={submitting || !isValidAmount}
            className="w-full h-11 rounded-md bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 disabled:opacity-50 transition-colors">
            {submitting ? "Submitting…" : `Request $${parsedAmount > 0 ? parsedAmount.toFixed(2) : "0.00"} Deposit`}
          </button>
        </div>
      )}
    </div>
  );
}

// ── Withdraw Tab ──────────────────────────────────────────────────────────────
function WithdrawTab() {
  const [amount, setAmount] = useState("");
  const [address, setAddress] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const { toast } = useToast();
  const qc = useQueryClient();

  const parsedAmount = parseFloat(amount) || 0;
  const isValidAmount = parsedAmount >= MIN_WITHDRAW;
  const totalDeducted = parsedAmount + TX_FEE;

  // Fetch available balance so we can warn before submit
  const { data: wallet } = useQuery<{ balance: number }>({
    queryKey: ["wallet"],
    queryFn: () => fetch("/api/wallet", { credentials: "include" }).then(r => r.json()),
    refetchInterval: 10000,
  });
  const availableBalance = wallet?.balance ?? null;
  const hasEnough = availableBalance !== null ? availableBalance >= totalDeducted : true;

  const handleSubmit = async () => {
    if (!isValidAmount) { toast({ title: "Invalid amount", description: `Minimum withdrawal is $${MIN_WITHDRAW}.`, variant: "destructive" }); return; }
    if (!address.trim()) { toast({ title: "Address required", description: "Enter your USDT TRC20 wallet address.", variant: "destructive" }); return; }
    if (!address.trim().startsWith("T")) { toast({ title: "Invalid address", description: "TRC20 addresses start with 'T'.", variant: "destructive" }); return; }

    setSubmitting(true);
    try {
      const res = await fetch("/api/transactions/withdraw", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method: "crypto_trc20", amount: parsedAmount, address: address.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed");
      toast({
        title: "Withdrawal Requested",
        description: `$${parsedAmount.toFixed(2)} locked for withdrawal. Total deducted: $${totalDeducted.toFixed(2)} (inc. $${TX_FEE} fee). Admin will process within 1–24 hrs.`,
      });
      qc.invalidateQueries({ queryKey: getGetTransactionsQueryKey() });
      qc.invalidateQueries({ queryKey: ["wallet"] });
      setAmount(""); setAddress("");
    } catch (e: unknown) {
      toast({ title: "Error", description: (e as Error).message, variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-lg border border-border bg-card p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Bitcoin className="h-4 w-4 text-yellow-400" />
          Withdraw USDT (TRC20)
        </div>

        {/* Available balance display */}
        {availableBalance !== null && (
          <div className="flex items-center justify-between rounded-md bg-muted/50 border border-border px-3 py-2 text-sm">
            <span className="text-muted-foreground text-xs uppercase font-semibold tracking-wider">Available Balance</span>
            <span className={`font-bold font-mono ${availableBalance <= 0 ? "text-destructive" : "text-foreground"}`}>
              ${availableBalance.toFixed(2)}
            </span>
          </div>
        )}

        {/* Amount */}
        <div>
          <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">Amount (USDT)</label>
          <div className="relative mt-1.5">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground font-mono text-sm">$</span>
            <input type="number" min={MIN_WITHDRAW} step="0.01" value={amount} onChange={e => setAmount(e.target.value)}
              placeholder={`Min. ${MIN_WITHDRAW}.00`}
              className={`w-full h-10 rounded-md border bg-muted/50 pl-7 pr-4 font-mono text-sm focus:outline-none transition-colors ${
                isValidAmount && !hasEnough ? "border-destructive focus:border-destructive" : "border-border focus:border-primary"
              }`} />
          </div>
          <div className="flex gap-2 mt-2 flex-wrap">
            {[10, 50, 100, 250, 500].map(q => (
              <button key={q} onClick={() => setAmount(String(q))}
                className="text-xs px-3 py-1 rounded-md border border-border hover:border-primary hover:text-primary transition-colors">${q}</button>
            ))}
          </div>
        </div>

        {/* TRC20 Address */}
        <div>
          <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">Your USDT TRC20 Address</label>
          <input type="text" value={address} onChange={e => setAddress(e.target.value)}
            placeholder="TRC20 address starting with T..."
            className="mt-1.5 w-full h-10 rounded-md border border-border bg-muted/50 px-3 font-mono text-sm focus:outline-none focus:border-primary" />
          <p className="text-[11px] text-muted-foreground mt-1">Double-check your address — crypto transfers are irreversible.</p>
        </div>

        {/* Fee breakdown */}
        {isValidAmount && (
          <div className="space-y-2">
            <FeeNote type="withdraw" amount={parsedAmount} />
            {!hasEnough && (
              <div className="flex items-center gap-2 rounded-md bg-destructive/10 border border-destructive/30 px-3 py-2 text-xs text-destructive">
                <XCircle className="h-3.5 w-3.5 shrink-0" />
                Insufficient balance. Need ${totalDeducted.toFixed(2)}, available ${(availableBalance ?? 0).toFixed(2)}.
              </div>
            )}
          </div>
        )}

        {/* Summary row */}
        {isValidAmount && (
          <div className="rounded-md border border-border divide-y divide-border text-xs">
            {[
              { label: "Withdrawal amount", value: `$${parsedAmount.toFixed(2)} USDT`, cls: "" },
              { label: "Processing fee", value: `−$${TX_FEE.toFixed(2)}`, cls: "text-destructive" },
              { label: "Total deducted from balance", value: `$${totalDeducted.toFixed(2)}`, cls: "font-bold text-foreground" },
            ].map(r => (
              <div key={r.label} className="flex justify-between items-center px-3 py-2">
                <span className="text-muted-foreground">{r.label}</span>
                <span className={`font-mono ${r.cls}`}>{r.value}</span>
              </div>
            ))}
          </div>
        )}

        <div className="rounded-md bg-yellow-500/5 border border-yellow-500/20 p-3 text-xs text-yellow-400/80 space-y-0.5">
          <p>• Funds are <strong>locked immediately</strong> upon submission</p>
          <p>• Processed within <strong>1–24 hours</strong> by admin</p>
          <p>• If rejected, funds are <strong>fully refunded</strong> to your balance</p>
        </div>

        <button onClick={handleSubmit}
          disabled={submitting || !isValidAmount || !address.trim() || !hasEnough}
          className="w-full h-11 rounded-md bg-destructive text-destructive-foreground font-semibold text-sm hover:bg-destructive/90 disabled:opacity-50 transition-colors flex items-center justify-center gap-2">
          {submitting
            ? <><div className="h-4 w-4 border-2 border-destructive-foreground border-t-transparent rounded-full animate-spin" />Processing…</>
            : `Withdraw $${isValidAmount ? parsedAmount.toFixed(2) : "0.00"} USDT`}
        </button>
      </div>
    </div>
  );
}

// ── History Tab ───────────────────────────────────────────────────────────────
function HistoryTab() {
  const { data: txs, isLoading } = useGetTransactions({
    query: { queryKey: getGetTransactionsQueryKey(), refetchInterval: 5000 },
  });

  return (
    <div className="bg-card border border-border rounded-lg overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="text-xs text-muted-foreground bg-muted/50 border-b border-border">
            <tr>
              <th className="px-4 py-3 font-medium">Date</th>
              <th className="px-4 py-3 font-medium">Type</th>
              <th className="px-4 py-3 font-medium">Method</th>
              <th className="px-4 py-3 font-medium text-right">Amount</th>
              <th className="px-4 py-3 font-medium text-right">Fee</th>
              <th className="px-4 py-3 font-medium text-right">Net</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {isLoading ? (
              <tr><td colSpan={7} className="p-8 text-center text-muted-foreground">Loading…</td></tr>
            ) : !txs?.length ? (
              <tr>
                <td colSpan={7} className="p-12 text-center text-muted-foreground">
                  <div className="text-lg font-medium mb-1">No transactions yet</div>
                  <p className="text-sm">Your deposit and withdrawal history will appear here.</p>
                </td>
              </tr>
            ) : (
              txs.map(tx => {
                const fee = (tx as any).fee ?? TX_FEE;
                const net = tx.type === "deposit" ? tx.amount - fee : tx.amount + fee;
                return (
                  <tr key={tx.id} className="hover:bg-muted/50 transition-colors">
                    <td className="px-4 py-3 font-mono text-muted-foreground text-xs whitespace-nowrap">
                      {format(new Date(tx.createdAt), "MMM d, HH:mm")}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center gap-1 text-xs font-bold uppercase ${tx.type === "deposit" ? "text-success" : "text-destructive"}`}>
                        {tx.type === "deposit" ? <ArrowDownCircle className="h-3.5 w-3.5" /> : <ArrowUpCircle className="h-3.5 w-3.5" />}
                        {tx.type}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground"><MethodLabel method={tx.method} /></td>
                    <td className="px-4 py-3 font-mono text-xs text-right text-foreground">${tx.amount.toFixed(2)}</td>
                    <td className="px-4 py-3 font-mono text-xs text-right text-muted-foreground">−${fee.toFixed(2)}</td>
                    <td className={`px-4 py-3 font-mono font-bold text-right text-xs ${tx.type === "deposit" ? "text-success" : "text-destructive"}`}>
                      {tx.type === "deposit" ? `+$${(tx.amount - fee).toFixed(2)}` : `−$${net.toFixed(2)}`}
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={tx.status} /></td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <div className="px-4 py-2 border-t border-border bg-muted/10 text-[11px] text-muted-foreground">
        A <strong>$1.00</strong> processing fee applies to every transaction. Deposits credit <em>amount − fee</em>; withdrawals deduct <em>amount + fee</em>.
      </div>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────
export default function Cashier() {
  const [tab, setTab] = useState<Tab>("deposit");
  const qc = useQueryClient();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const payment = params.get("payment");
    if (payment === "success" || payment === "cancelled") {
      setTab("history");
      qc.invalidateQueries({ queryKey: getGetTransactionsQueryKey() });
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, [qc]);

  return (
    <div className="max-w-2xl mx-auto p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Wallet className="h-6 w-6 text-primary" />Cashier
        </h1>
        <p className="text-muted-foreground text-sm mt-1">
          Deposit or withdraw funds. A <strong className="text-foreground">$1 processing fee</strong> applies to every transaction.
        </p>
      </div>

      <div className="flex gap-1 p-1 bg-muted rounded-lg">
        {(["deposit", "withdraw", "history"] as Tab[]).map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`flex-1 py-2 text-sm font-medium rounded-md capitalize transition-colors ${tab === t ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>
            {t}
          </button>
        ))}
      </div>

      {tab === "deposit"  && <DepositTab />}
      {tab === "withdraw" && <WithdrawTab />}
      {tab === "history"  && <HistoryTab />}
    </div>
  );
}
