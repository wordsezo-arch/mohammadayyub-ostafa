import { useState, useEffect, useRef } from "react";
import { Copy, CheckCheck, Wallet, CreditCard, Bitcoin, ArrowDownCircle, ArrowUpCircle, Clock, CheckCircle, XCircle, AlertCircle, Upload, ImageIcon, X } from "lucide-react";
import { useGetTransactions, getGetTransactionsQueryKey, useCreateWithdrawal } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";

const DEPOSIT_ADDRESS = "TDyFCozZakn6mzLwqHidQQmUv53HT77XVB";
const MIN_DEPOSIT = 10;
const MIN_WITHDRAW = 10;

type Tab = "deposit" | "withdraw" | "history";
type Method = "crypto_trc20" | "card_visa" | "card_mastercard";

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
  if (method === "card_visa") return <span className="flex items-center gap-1"><CreditCard className="h-3 w-3" />Visa</span>;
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

// ── Screenshot picker ─────────────────────────────────────────────────────────
function ScreenshotPicker({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (dataUrl: string | null) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  const handleFile = (file: File) => {
    if (!file.type.startsWith("image/")) {
      toast({ title: "Invalid file", description: "Please select an image file.", variant: "destructive" });
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      toast({ title: "File too large", description: "Screenshot must be under 6 MB.", variant: "destructive" });
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => onChange(e.target?.result as string);
    reader.readAsDataURL(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  };

  return (
    <div>
      <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">
        Payment Screenshot <span className="text-yellow-400 normal-case font-normal">(required)</span>
      </label>

      {value ? (
        <div className="mt-1.5 relative rounded-lg overflow-hidden border border-border">
          <img src={value} alt="Payment screenshot" className="w-full max-h-64 object-contain bg-muted/30" />
          <button
            onClick={() => onChange(null)}
            className="absolute top-2 right-2 h-7 w-7 rounded-full bg-background/90 border border-border flex items-center justify-center hover:bg-destructive/10 hover:text-destructive transition-colors"
            title="Remove screenshot"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <div
          onClick={() => inputRef.current?.click()}
          onDrop={handleDrop}
          onDragOver={(e) => e.preventDefault()}
          className="mt-1.5 border-2 border-dashed border-border rounded-lg p-6 flex flex-col items-center gap-2 cursor-pointer hover:border-primary/50 hover:bg-primary/3 transition-colors"
        >
          <Upload className="h-7 w-7 text-muted-foreground" />
          <p className="text-sm text-muted-foreground text-center">
            Drop your screenshot here or <span className="text-primary font-medium">browse</span>
          </p>
          <p className="text-xs text-muted-foreground">PNG, JPG, WEBP · Max 6 MB</p>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }}
      />
    </div>
  );
}

// ── Deposit Tab ───────────────────────────────────────────────────────────────
function DepositTab() {
  const [method, setMethod] = useState<Method>("crypto_trc20");
  const [amount, setAmount] = useState("");
  const [screenshot, setScreenshot] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const { toast } = useToast();
  const qc = useQueryClient();

  const handleCryptoDeposit = async () => {
    const amt = parseFloat(amount);
    if (!amount || isNaN(amt) || amt < MIN_DEPOSIT) {
      toast({ title: "Invalid amount", description: `Minimum deposit is $${MIN_DEPOSIT} USDT.`, variant: "destructive" }); return;
    }
    if (!screenshot) {
      toast({ title: "Screenshot required", description: "Please attach a screenshot of your payment.", variant: "destructive" }); return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/transactions/deposit", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          method: "crypto_trc20",
          amount: amt,
          address: DEPOSIT_ADDRESS,
          note: "Manual USDT TRC20 deposit with screenshot",
          screenshotUrl: screenshot,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed");
      toast({ title: "Deposit Submitted", description: `$${amt.toFixed(2)} USDT deposit submitted. Admin will verify and credit your account shortly.` });
      qc.invalidateQueries({ queryKey: getGetTransactionsQueryKey() });
      setAmount("");
      setScreenshot(null);
    } catch {
      toast({ title: "Error", description: "Could not submit deposit.", variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCardDeposit = async () => {
    const amt = parseFloat(amount);
    if (!amount || isNaN(amt) || amt < MIN_DEPOSIT) {
      toast({ title: "Invalid amount", description: `Minimum deposit is $${MIN_DEPOSIT}.`, variant: "destructive" }); return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/transactions/deposit", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method, amount: amt, note: `Manual ${method === "card_visa" ? "Visa" : "Mastercard"} deposit` }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed");
      toast({ title: "Deposit Requested", description: `$${amt.toFixed(2)} deposit submitted for review. Our team will process it within 24 hours.` });
      qc.invalidateQueries({ queryKey: getGetTransactionsQueryKey() });
      setAmount("");
    } catch {
      toast({ title: "Error", description: "Could not submit deposit.", variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Method selector */}
      <div>
        <p className="text-xs text-muted-foreground uppercase font-semibold mb-3 tracking-wider">Select deposit method</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {([
            { id: "crypto_trc20",    label: "USDT / Binance", sub: "TRC20 Network",    icon: Bitcoin },
            { id: "card_visa",       label: "Visa",           sub: "Manual review",    icon: CreditCard },
            { id: "card_mastercard", label: "Mastercard",     sub: "Manual review",    icon: CreditCard },
          ] as { id: Method; label: string; sub: string; icon: typeof Bitcoin }[]).map(m => (
            <button
              key={m.id}
              onClick={() => { setMethod(m.id); setAmount(""); setScreenshot(null); }}
              className={`flex items-center gap-3 p-4 rounded-lg border text-left transition-colors ${
                method === m.id
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border hover:border-muted-foreground/50"
              }`}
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

      {/* ── USDT TRC20 panel ── */}
      {method === "crypto_trc20" && (
        <div className="rounded-lg border border-border bg-card p-5 space-y-5">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Bitcoin className="h-4 w-4 text-yellow-400" />
            Manual USDT (TRC20) Deposit
          </div>

          {/* QR + address side by side on sm+ */}
          <div className="flex flex-col sm:flex-row gap-4 items-start">
            {/* QR code via public API */}
            <div className="shrink-0 rounded-lg overflow-hidden border border-border bg-white p-2 self-center">
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(DEPOSIT_ADDRESS)}&margin=4`}
                alt="USDT TRC20 QR Code"
                width={150}
                height={150}
                className="block"
              />
            </div>

            <div className="flex-1 space-y-3">
              {/* Wallet address */}
              <div className="rounded-md bg-muted/50 border border-border p-3">
                <p className="text-[10px] text-muted-foreground uppercase font-semibold mb-1.5 tracking-wider">Deposit Address (TRC20)</p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 text-xs font-mono break-all text-foreground">{DEPOSIT_ADDRESS}</code>
                  <CopyButton value={DEPOSIT_ADDRESS} />
                </div>
              </div>

              {/* Warning */}
              <div className="rounded-md bg-yellow-500/5 border border-yellow-500/20 p-3 text-xs text-yellow-400 space-y-0.5">
                <p className="font-semibold">Important:</p>
                <ul className="list-disc list-inside space-y-0.5 text-yellow-400/80 mt-1">
                  <li>Send <strong>USDT only</strong> on the <strong>TRC20</strong> network</li>
                  <li>Minimum: <strong>${MIN_DEPOSIT} USDT</strong></li>
                  <li>Other tokens/networks = permanent loss</li>
                </ul>
              </div>
            </div>
          </div>

          {/* Step-by-step instructions */}
          <div className="rounded-md bg-muted/30 border border-border p-4 text-xs text-muted-foreground space-y-2">
            <p className="font-semibold text-foreground text-sm">How to deposit:</p>
            <div className="space-y-1.5 mt-1">
              <p><span className="text-primary font-bold">1.</span> Send USDT (TRC20) to the address above</p>
              <p><span className="text-primary font-bold">2.</span> Take a screenshot showing the completed transaction</p>
              <p><span className="text-primary font-bold">3.</span> Enter the amount below, attach the screenshot, and submit</p>
              <p><span className="text-primary font-bold">4.</span> Admin verifies on-chain and credits your account</p>
            </div>
          </div>

          {/* Amount */}
          <div>
            <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">Amount Sent (USDT)</label>
            <input
              type="number" min={MIN_DEPOSIT} step="0.01" value={amount}
              onChange={e => setAmount(e.target.value)}
              placeholder={`Min. ${MIN_DEPOSIT}`}
              className="mt-1.5 w-full h-10 rounded-md border border-border bg-muted/50 px-3 font-mono text-sm focus:outline-none focus:border-primary"
            />
          </div>

          {/* Screenshot upload */}
          <ScreenshotPicker value={screenshot} onChange={setScreenshot} />

          <button
            onClick={handleCryptoDeposit}
            disabled={submitting || !amount || parseFloat(amount) < MIN_DEPOSIT || !screenshot}
            className="w-full h-11 rounded-md bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
          >
            {submitting ? (
              <><div className="h-4 w-4 border-2 border-primary-foreground border-t-transparent rounded-full animate-spin" />Submitting…</>
            ) : (
              <><ImageIcon className="h-4 w-4" />Submit Deposit + Screenshot</>
            )}
          </button>
        </div>
      )}

      {/* ── Card panel (manual review) ── */}
      {(method === "card_visa" || method === "card_mastercard") && (
        <div className="rounded-lg border border-border bg-card p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <CreditCard className="h-4 w-4 text-primary" />
            {method === "card_visa" ? "Visa" : "Mastercard"} Deposit — Manual Review
          </div>
          <div className="rounded-md bg-muted/30 border border-border p-3 text-xs text-muted-foreground">
            Enter the amount you wish to deposit. Our support team will contact you with payment instructions and credit your account within 24 hours.
          </div>
          <div>
            <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">Amount (USD)</label>
            <div className="relative mt-1.5">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground font-mono">$</span>
              <input
                type="number" min={MIN_DEPOSIT} step="0.01" value={amount}
                onChange={e => setAmount(e.target.value)}
                placeholder={`Min. ${MIN_DEPOSIT}.00`}
                className="w-full h-10 rounded-md border border-border bg-muted/50 pl-7 pr-4 font-mono text-sm focus:outline-none focus:border-primary"
              />
            </div>
            <div className="flex gap-2 mt-2 flex-wrap">
              {[50, 100, 250, 500, 1000].map(q => (
                <button key={q} onClick={() => setAmount(String(q))}
                  className="text-xs px-3 py-1 rounded-md border border-border hover:border-primary hover:text-primary transition-colors">
                  ${q}
                </button>
              ))}
            </div>
          </div>
          <button
            onClick={handleCardDeposit}
            disabled={submitting || !amount || parseFloat(amount) < MIN_DEPOSIT}
            className="w-full h-11 rounded-md bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 disabled:opacity-50 transition-colors"
          >
            {submitting ? "Submitting…" : `Request $${amount ? parseFloat(amount).toFixed(2) : "0.00"} Deposit`}
          </button>
        </div>
      )}
    </div>
  );
}

// ── Withdraw Tab ──────────────────────────────────────────────────────────────
function WithdrawTab() {
  const [method, setMethod] = useState<Method>("crypto_trc20");
  const [amount, setAmount] = useState("");
  const [toAddress, setToAddress] = useState("");
  const [cardNumber, setCardNumber] = useState("");
  const [expiry, setExpiry] = useState("");
  const { toast } = useToast();
  const qc = useQueryClient();
  const createWithdrawal = useCreateWithdrawal();

  const handleSubmit = () => {
    const amt = parseFloat(amount);
    if (!amount || isNaN(amt) || amt < MIN_WITHDRAW) {
      toast({ title: "Invalid amount", description: `Minimum withdrawal is $${MIN_WITHDRAW}.`, variant: "destructive" }); return;
    }
    if (method === "crypto_trc20" && !toAddress.trim()) {
      toast({ title: "Address required", description: "Please enter your TRC20 wallet address.", variant: "destructive" }); return;
    }
    const cardLast4 = method !== "crypto_trc20" ? cardNumber.replace(/\s/g, "").slice(-4) || undefined : undefined;
    createWithdrawal.mutate(
      { data: { method, amount: amt, address: method === "crypto_trc20" ? toAddress.trim() : undefined, cardLast4, note: method !== "crypto_trc20" ? `Card ending ${cardLast4}` : undefined } },
      {
        onSuccess: () => {
          toast({ title: "Withdrawal Requested", description: `$${amt.toFixed(2)} withdrawal is pending processing (1–24 hours).` });
          qc.invalidateQueries({ queryKey: getGetTransactionsQueryKey() });
          setAmount(""); setToAddress(""); setCardNumber(""); setExpiry("");
        },
        onError: () => toast({ title: "Error", description: "Could not submit withdrawal.", variant: "destructive" }),
      }
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs text-muted-foreground uppercase font-semibold mb-3 tracking-wider">Select withdrawal method</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {([
            { id: "crypto_trc20",    label: "USDT / Binance", sub: "TRC20 Network",     icon: Bitcoin },
            { id: "card_visa",       label: "Visa",           sub: "3–5 business days", icon: CreditCard },
            { id: "card_mastercard", label: "Mastercard",     sub: "3–5 business days", icon: CreditCard },
          ] as { id: Method; label: string; sub: string; icon: typeof Bitcoin }[]).map(m => (
            <button key={m.id} onClick={() => setMethod(m.id)}
              className={`flex items-center gap-3 p-4 rounded-lg border text-left transition-colors ${
                method === m.id ? "border-primary bg-primary/10 text-primary" : "border-border hover:border-muted-foreground/50"
              }`}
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

      {method === "crypto_trc20" && (
        <div className="rounded-lg border border-border bg-card p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Bitcoin className="h-4 w-4 text-yellow-400" />Withdraw USDT (TRC20)
          </div>
          <div>
            <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">Your TRC20 Wallet Address</label>
            <input type="text" value={toAddress} onChange={e => setToAddress(e.target.value)} placeholder="T..."
              className="mt-1.5 w-full h-10 rounded-md border border-border bg-muted/50 px-3 font-mono text-sm focus:outline-none focus:border-primary" />
          </div>
          <div>
            <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">Amount (USDT)</label>
            <input type="number" min={MIN_WITHDRAW} step="0.01" value={amount} onChange={e => setAmount(e.target.value)} placeholder={`Min. ${MIN_WITHDRAW}`}
              className="mt-1.5 w-full h-10 rounded-md border border-border bg-muted/50 px-3 font-mono text-sm focus:outline-none focus:border-primary" />
          </div>
          <div className="rounded-md bg-yellow-500/5 border border-yellow-500/20 p-3 text-xs text-yellow-400/80 space-y-0.5">
            <p>• Withdrawals are processed within <strong>1–24 hours</strong></p>
            <p>• Minimum withdrawal: <strong>${MIN_WITHDRAW} USDT</strong></p>
            <p>• Double-check your address — crypto transfers are irreversible</p>
          </div>
          <button onClick={handleSubmit} disabled={createWithdrawal.isPending}
            className="w-full h-11 rounded-md bg-destructive text-destructive-foreground font-semibold text-sm hover:bg-destructive/90 disabled:opacity-50 transition-colors">
            {createWithdrawal.isPending ? "Submitting…" : "Request Withdrawal"}
          </button>
        </div>
      )}

      {(method === "card_visa" || method === "card_mastercard") && (
        <div className="rounded-lg border border-border bg-card p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <CreditCard className="h-4 w-4 text-primary" />
            {method === "card_visa" ? "Visa" : "Mastercard"} Withdrawal
          </div>
          <div className="grid grid-cols-1 gap-3">
            <div>
              <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">Card Number (for reference)</label>
              <input type="text" maxLength={19} value={cardNumber}
                onChange={e => { const v = e.target.value.replace(/\D/g, "").slice(0, 16); setCardNumber(v.replace(/(.{4})/g, "$1 ").trim()); }}
                placeholder="1234 5678 9012 3456"
                className="mt-1.5 w-full h-10 rounded-md border border-border bg-muted/50 px-3 font-mono text-sm focus:outline-none focus:border-primary" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">Expiry</label>
              <input type="text" maxLength={5} value={expiry}
                onChange={e => { const v = e.target.value.replace(/\D/g, "").slice(0, 4); setExpiry(v.length > 2 ? v.slice(0, 2) + "/" + v.slice(2) : v); }}
                placeholder="MM/YY"
                className="mt-1.5 w-full h-10 rounded-md border border-border bg-muted/50 px-3 font-mono text-sm focus:outline-none focus:border-primary" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">Amount (USD)</label>
              <input type="number" min={MIN_WITHDRAW} step="0.01" value={amount} onChange={e => setAmount(e.target.value)} placeholder={`Min. $${MIN_WITHDRAW}`}
                className="mt-1.5 w-full h-10 rounded-md border border-border bg-muted/50 px-3 font-mono text-sm focus:outline-none focus:border-primary" />
            </div>
          </div>
          <div className="rounded-md bg-muted/30 border border-border p-3 text-xs text-muted-foreground">
            Card withdrawals are reviewed by our team and processed within 3–5 business days.
          </div>
          <button onClick={handleSubmit} disabled={createWithdrawal.isPending || !cardNumber || !expiry}
            className="w-full h-11 rounded-md bg-destructive text-destructive-foreground font-semibold text-sm hover:bg-destructive/90 disabled:opacity-50 transition-colors">
            {createWithdrawal.isPending ? "Submitting…" : "Request Withdrawal"}
          </button>
        </div>
      )}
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
              <th className="px-4 py-3 font-medium">Details</th>
              <th className="px-4 py-3 font-medium text-right">Amount</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {isLoading ? (
              <tr><td colSpan={6} className="p-8 text-center text-muted-foreground">Loading transactions…</td></tr>
            ) : !txs?.length ? (
              <tr>
                <td colSpan={6} className="p-12 text-center text-muted-foreground">
                  <div className="text-lg font-medium mb-1">No transactions yet</div>
                  <p className="text-sm">Your deposit and withdrawal history will appear here.</p>
                </td>
              </tr>
            ) : (
              txs.map(tx => (
                <tr key={tx.id} className="hover:bg-muted/50 transition-colors">
                  <td className="px-4 py-3 font-mono text-muted-foreground text-xs">
                    {format(new Date(tx.createdAt), "MMM d, HH:mm")}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex items-center gap-1 text-xs font-bold uppercase ${
                      tx.type === "deposit" ? "text-success" : "text-destructive"
                    }`}>
                      {tx.type === "deposit" ? <ArrowDownCircle className="h-3.5 w-3.5" /> : <ArrowUpCircle className="h-3.5 w-3.5" />}
                      {tx.type}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground"><MethodLabel method={tx.method} /></td>
                  <td className="px-4 py-3 text-xs text-muted-foreground font-mono max-w-[160px] truncate">
                    {(tx as any).address ?? tx.note ?? (tx.cardLast4 ? `···· ${tx.cardLast4}` : "—")}
                  </td>
                  <td className={`px-4 py-3 font-mono font-bold text-right text-xs ${
                    tx.type === "deposit" ? "text-success" : "text-destructive"
                  }`}>
                    {tx.type === "deposit" ? "+" : "−"}${tx.amount.toFixed(2)} {tx.currency}
                  </td>
                  <td className="px-4 py-3"><StatusBadge status={tx.status} /></td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── Main Cashier Page ─────────────────────────────────────────────────────────
export default function Cashier() {
  const [tab, setTab] = useState<Tab>("deposit");
  const qc = useQueryClient();

  // Detect Stripe return (success or cancelled) — kept for backward compat
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const payment = params.get("payment");
    if (payment === "success" || payment === "cancelled") {
      setTab("history");
      qc.invalidateQueries({ queryKey: getGetTransactionsQueryKey() });
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, [qc]);

  const tabs: { id: Tab; label: string }[] = [
    { id: "deposit",  label: "Deposit" },
    { id: "withdraw", label: "Withdraw" },
    { id: "history",  label: "History" },
  ];

  return (
    <div className="max-w-2xl mx-auto p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Wallet className="h-6 w-6 text-primary" />
          Cashier
        </h1>
        <p className="text-muted-foreground text-sm mt-1">
          Deposit funds or request a withdrawal from your trading account.
        </p>
      </div>

      <div className="flex gap-1 p-1 bg-muted rounded-lg">
        {tabs.map(t => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`flex-1 py-2 text-sm font-medium rounded-md transition-colors ${
              tab === t.id ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "deposit"  && <DepositTab />}
      {tab === "withdraw" && <WithdrawTab />}
      {tab === "history"  && <HistoryTab />}
    </div>
  );
}
