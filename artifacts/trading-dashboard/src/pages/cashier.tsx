import { useState, useEffect, useRef } from "react";
import {
  Copy, CheckCheck, Wallet, CreditCard, Bitcoin,
  ArrowDownCircle, ArrowUpCircle, Clock, CheckCircle, XCircle,
  AlertCircle, Upload, ImageIcon, X, Info, Shield, Lock,
  ExternalLink, Search, Loader2, BadgeCheck, ShieldCheck, Smartphone,
  MapPin, PhoneCall,
} from "lucide-react";
import {
  useGetTransactions, getGetTransactionsQueryKey,
  useVerifyTxid,
} from "@workspace/api-client-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";

const DEPOSIT_ADDRESS = "TDyFCozZakn6mzLwqHidQQmUv53HT77XVB";
const TX_FEE    = 1.00;
const MIN_DEPOSIT  = 10;
const MIN_WITHDRAW = 10;

type Tab = "deposit" | "whish" | "withdraw" | "history";

// ── Helpers ───────────────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { icon: React.ReactNode; label: string; cls: string }> = {
    pending:   { icon: <Clock className="h-3 w-3" />,       label: "Pending",   cls: "bg-yellow-500/10 text-yellow-400 border border-yellow-500/20" },
    completed: { icon: <CheckCircle className="h-3 w-3" />, label: "Confirmed", cls: "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20" },
    failed:    { icon: <XCircle className="h-3 w-3" />,     label: "Failed",    cls: "bg-destructive/10 text-destructive border border-destructive/20" },
    cancelled: { icon: <AlertCircle className="h-3 w-3" />, label: "Cancelled", cls: "bg-muted text-muted-foreground border border-border" },
  };
  const { icon, label, cls } = map[status] ?? map.pending;
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider ${cls}`}>
      {icon}{label}
    </span>
  );
}

function TxidVerifiedBadge({ status }: { status: string | null }) {
  if (!status || status === "skipped") return null;
  if (status === "verified")
    return <span className="inline-flex items-center gap-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-1.5 py-0.5 rounded-full"><BadgeCheck className="h-2.5 w-2.5" />On-chain ✓</span>;
  if (status === "failed")
    return <span className="inline-flex items-center gap-0.5 text-[9px] font-bold uppercase tracking-wider text-red-400 bg-red-500/10 border border-red-500/20 px-1.5 py-0.5 rounded-full"><XCircle className="h-2.5 w-2.5" />Unverified</span>;
  return <span className="inline-flex items-center gap-0.5 text-[9px] text-yellow-400 bg-yellow-500/10 border border-yellow-500/20 px-1.5 py-0.5 rounded-full uppercase tracking-wider font-bold"><Clock className="h-2.5 w-2.5" />Pending</span>;
}

function MethodLabel({ method }: { method: string }) {
  if (method === "crypto_trc20") return <span className="flex items-center gap-1"><Bitcoin className="h-3 w-3 text-yellow-400" />USDT TRC20</span>;
  if (method === "card_visa")    return <span className="flex items-center gap-1"><CreditCard className="h-3 w-3" />Visa</span>;
  if (method === "whish_money")  return (
    <span className="inline-flex items-center gap-1 font-bold text-[10px] px-2 py-0.5 rounded-full"
      style={{ background: "linear-gradient(90deg,#00b06b22,#f7941d22)", color: "#00b06b", border: "1px solid #00b06b55" }}>
      <span style={{ color: "#f7941d" }}>●</span>Whish Money
    </span>
  );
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

function FeeNote({ type, amount }: { type: "deposit" | "withdraw"; amount: number }) {
  const net   = type === "deposit" ? amount - TX_FEE : amount;
  const total = type === "deposit" ? amount : amount + TX_FEE;
  return (
    <div className="flex items-start gap-2 rounded-md bg-primary/5 border border-primary/15 px-3 py-2 text-xs text-muted-foreground">
      <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-primary" />
      <span>
        Processing fee: <span className="font-semibold text-foreground">${TX_FEE.toFixed(2)}</span>
        {type === "deposit"
          ? <> — You'll receive <span className="font-semibold text-success">${net.toFixed(2)}</span> after fee.</>
          : <> — Total deducted: <span className="font-semibold text-destructive">${total.toFixed(2)}</span>.</>
        }
      </span>
    </div>
  );
}

function ScreenshotPicker({ value, onChange }: { value: string | null; onChange: (v: string | null) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  const handleFile = (file: File) => {
    const knownImageType = file.type.startsWith("image/");
    const heicByExtension = /\.(heic|heif)$/i.test(file.name);
    const emptyType = file.type === "";
    if (!knownImageType && !heicByExtension && !emptyType) {
      toast({ title: "Invalid file", description: "Please select an image (JPG, PNG, WEBP, HEIC…).", variant: "destructive" });
      return;
    }
    if (file.size > 12 * 1024 * 1024) { toast({ title: "File too large", description: "Max 12 MB.", variant: "destructive" }); return; }
    const reader = new FileReader();
    reader.onload = (e) => onChange(e.target?.result as string);
    reader.readAsDataURL(file);
  };

  return (
    <div>
      <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">
        Payment Screenshot <span className="text-muted-foreground/60 normal-case font-normal">(optional but recommended)</span>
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
          className="mt-1.5 border-2 border-dashed border-border rounded-lg p-5 flex flex-col items-center gap-2 cursor-pointer hover:border-primary/50 hover:bg-primary/3 transition-colors"
        >
          <Upload className="h-6 w-6 text-muted-foreground" />
          <p className="text-sm text-muted-foreground text-center">Drop screenshot or <span className="text-primary font-medium">browse</span></p>
          <p className="text-xs text-muted-foreground">PNG, JPG, WEBP, HEIC · Max 12 MB</p>
        </div>
      )}
      <input ref={inputRef} type="file" accept="image/*,.heic,.heif" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }} />
    </div>
  );
}

// ── Security Badges ───────────────────────────────────────────────────────────
function SecurityBadges() {
  return (
    <div className="rounded-lg border border-border bg-muted/20 px-4 py-3">
      <div className="flex items-center gap-1.5 mb-2.5">
        <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
        <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">Secure & Verified Platform</span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {[
          { icon: <Lock className="h-4 w-4 text-emerald-400" />,   label: "256-bit SSL",       sub: "Encrypted connection" },
          { icon: <Shield className="h-4 w-4 text-blue-400" />,    label: "Secure Payments",   sub: "Protected transactions" },
          { icon: <BadgeCheck className="h-4 w-4 text-yellow-400" />, label: "TRC20 Verified", sub: "On-chain confirmation" },
          { icon: <ShieldCheck className="h-4 w-4 text-purple-400" />, label: "2FA Protected", sub: "Session security" },
        ].map(b => (
          <div key={b.label} className="flex flex-col items-center gap-1 rounded-md bg-muted/40 border border-border px-2 py-2.5 text-center">
            {b.icon}
            <span className="text-[10px] font-bold text-foreground leading-tight">{b.label}</span>
            <span className="text-[9px] text-muted-foreground leading-tight">{b.sub}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── TXID Verifier component ───────────────────────────────────────────────────
type VerifyState = "idle" | "checking" | "verified" | "failed";

function TxidInput({
  value, onChange, amount, onVerifyResult,
}: {
  value: string;
  onChange: (v: string) => void;
  amount: number;
  onVerifyResult?: (verified: boolean) => void;
}) {
  const [verifyState, setVerifyState] = useState<VerifyState>("idle");
  const [verifyMsg,   setVerifyMsg]   = useState<string>("");
  const { mutate: verify }            = useVerifyTxid();

  // Reset verification state whenever the txid or amount changes
  useEffect(() => {
    setVerifyState("idle");
    setVerifyMsg("");
  }, [value, amount]);

  const handleVerify = () => {
    if (!value.trim() || amount <= 0) return;
    setVerifyState("checking");
    verify(
      { data: { txid: value.trim(), amount } },
      {
        onSuccess: (res) => {
          setVerifyState(res.verified ? "verified" : "failed");
          setVerifyMsg(res.message);
          onVerifyResult?.(res.verified);
        },
        onError: () => {
          setVerifyState("failed");
          setVerifyMsg("Could not reach the TRON network. Your deposit will be reviewed manually.");
          onVerifyResult?.(false);
        },
      },
    );
  };

  const borderCls =
    verifyState === "verified" ? "border-emerald-500/70 focus:border-emerald-500"
    : verifyState === "failed"  ? "border-red-500/50 focus:border-red-500"
    : "border-border focus:border-primary";

  return (
    <div className="space-y-2">
      <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider flex items-center gap-1.5">
        Transaction ID (TXID / Hash)
        <span className="text-red-400 normal-case font-normal">(required)</span>
      </label>
      <div className="flex gap-2">
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value.trim())}
          placeholder="64-character TRON transaction hash..."
          className={`flex-1 h-10 rounded-md border bg-muted/50 px-3 font-mono text-xs focus:outline-none transition-colors ${borderCls}`}
        />
        <button
          type="button"
          onClick={handleVerify}
          disabled={!value.trim() || amount < MIN_DEPOSIT || verifyState === "checking"}
          className="h-10 px-3 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold disabled:opacity-40 flex items-center gap-1.5 whitespace-nowrap transition-colors"
        >
          {verifyState === "checking"
            ? <><Loader2 className="h-3.5 w-3.5 animate-spin" />Checking…</>
            : <><Search className="h-3.5 w-3.5" />Verify</>}
        </button>
      </div>

      {/* Status message */}
      {verifyState === "verified" && (
        <div className="flex items-start gap-2 rounded-md bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-400">
          <CheckCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          <span>{verifyMsg}</span>
        </div>
      )}
      {verifyState === "failed" && (
        <div className="flex items-start gap-2 rounded-md bg-red-500/10 border border-red-500/30 px-3 py-2 text-xs text-red-400">
          <XCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          <span>{verifyMsg}</span>
        </div>
      )}
      {verifyState === "idle" && value.trim().length > 10 && amount >= MIN_DEPOSIT && (
        <p className="text-[11px] text-muted-foreground">Click <strong>Verify</strong> to confirm your transaction on-chain before submitting.</p>
      )}
      {/* Explorer link */}
      {value.trim().length >= 60 && (
        <a
          href={`https://tronscan.org/#/transaction/${value.trim()}`}
          target="_blank" rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[11px] text-blue-400 hover:underline"
        >
          <ExternalLink className="h-3 w-3" />View on TronScan
        </a>
      )}
    </div>
  );
}

// ── Deposit Tab ───────────────────────────────────────────────────────────────
function DepositTab() {
  const [amount,     setAmount]     = useState("");
  const [txid,       setTxid]       = useState("");
  const [screenshot, setScreenshot] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const { toast } = useToast();
  const qc = useQueryClient();

  const parsedAmount  = parseFloat(amount) || 0;
  const isValidAmount = parsedAmount >= MIN_DEPOSIT;

  const handleDeposit = async () => {
    if (!isValidAmount) {
      toast({ title: "Invalid amount", description: `Min $${MIN_DEPOSIT} USDT.`, variant: "destructive" }); return;
    }
    if (!txid.trim()) {
      toast({ title: "TXID required", description: "Enter the Transaction ID / Hash from your wallet app.", variant: "destructive" }); return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/transactions/deposit", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          method: "crypto_trc20",
          amount: parsedAmount,
          address: DEPOSIT_ADDRESS,
          txid: txid.trim(),
          screenshotUrl: screenshot,
          note: "Manual USDT TRC20 deposit",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed");

      const verified = data.txidVerified === "verified";
      toast({
        title: verified ? "Deposit Verified & Submitted ✓" : "Deposit Submitted",
        description: verified
          ? `$${parsedAmount.toFixed(2)} USDT confirmed on-chain. Your account will be credited $${(parsedAmount - TX_FEE).toFixed(2)} shortly.`
          : `$${parsedAmount.toFixed(2)} USDT pending admin review. You'll receive $${(parsedAmount - TX_FEE).toFixed(2)} after the $${TX_FEE} fee once approved.`,
      });
      qc.invalidateQueries({ queryKey: getGetTransactionsQueryKey() });
      setAmount(""); setTxid(""); setScreenshot(null);
    } catch (e: unknown) {
      toast({ title: "Error", description: (e as Error).message, variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <SecurityBadges />

      <div className="rounded-lg border border-border bg-card p-5 space-y-5">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Bitcoin className="h-4 w-4 text-yellow-400" />Manual USDT (TRC20) Deposit
        </div>

        {/* QR + address */}
        <div className="flex flex-col sm:flex-row gap-4 items-start">
          <div className="shrink-0 rounded-lg overflow-hidden border border-border bg-white p-2 self-center">
            <img
              src={`https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(DEPOSIT_ADDRESS)}&margin=4`}
              alt="USDT TRC20 QR Code" width={150} height={150} className="block"
            />
          </div>
          <div className="flex-1 space-y-3">
            <div className="rounded-md bg-muted/50 border border-border p-3">
              <p className="text-[10px] text-muted-foreground uppercase font-semibold mb-1.5 tracking-wider">Deposit Address (TRC20 only)</p>
              <div className="flex items-center gap-2">
                <code className="flex-1 text-xs font-mono break-all text-foreground">{DEPOSIT_ADDRESS}</code>
                <CopyButton value={DEPOSIT_ADDRESS} />
              </div>
            </div>
            <div className="rounded-md bg-yellow-500/5 border border-yellow-500/20 p-3 text-xs text-yellow-400/80 space-y-0.5">
              <p className="font-semibold text-yellow-400">⚠ Important:</p>
              <p>• Send <strong>USDT only</strong> on the <strong>TRC20</strong> network</p>
              <p>• Other tokens or networks = permanent loss</p>
              <p>• Min deposit: <strong>${MIN_DEPOSIT} USDT</strong></p>
            </div>
          </div>
        </div>

        {/* Steps */}
        <div className="rounded-md bg-muted/30 border border-border p-4 text-xs text-muted-foreground space-y-1.5">
          <p className="font-semibold text-foreground">How to deposit:</p>
          <p><span className="text-primary font-bold">1.</span> Send USDT (TRC20) to the address above</p>
          <p><span className="text-primary font-bold">2.</span> Copy the Transaction ID (TXID) from your wallet app</p>
          <p><span className="text-primary font-bold">3.</span> Enter the amount and TXID below, then click <strong>Verify</strong></p>
          <p><span className="text-primary font-bold">4.</span> If verified on-chain, your balance is credited automatically</p>
        </div>

        {/* Amount */}
        <div>
          <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">Amount Sent (USDT)</label>
          <input
            type="text" inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
            placeholder={`Min. ${MIN_DEPOSIT}`}
            className="mt-1.5 w-full h-10 rounded-md border border-border bg-muted/50 px-3 font-mono text-sm focus:outline-none focus:border-primary"
          />
          <div className="flex gap-1.5 mt-2 flex-wrap">
            {[10, 50, 100, 250, 500, 1000].map(q => (
              <button key={q} onClick={() => setAmount(String(q))}
                className="text-xs px-2.5 py-1 rounded border border-border hover:border-primary hover:text-primary transition-colors">
                ${q}
              </button>
            ))}
          </div>
        </div>

        {isValidAmount && <FeeNote type="deposit" amount={parsedAmount} />}

        {/* TXID input with blockchain verifier */}
        <TxidInput
          value={txid}
          onChange={setTxid}
          amount={parsedAmount}
        />

        <ScreenshotPicker value={screenshot} onChange={setScreenshot} />

        <button
          onClick={handleDeposit}
          disabled={submitting || !isValidAmount || !txid.trim()}
          className="w-full h-11 rounded-md bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 disabled:opacity-50 transition-colors flex items-center justify-center gap-2"
        >
          {submitting
            ? <><div className="h-4 w-4 border-2 border-primary-foreground border-t-transparent rounded-full animate-spin" />Submitting…</>
            : <><ImageIcon className="h-4 w-4" />Submit Deposit</>}
        </button>
      </div>
    </div>
  );
}

// ── Wallet type ───────────────────────────────────────────────────────────────
interface WalletData {
  balance: number; equity: number; freeMargin: number;
  margin: number; floatingPnl: number; marginLevel: number;
}

// ── Shared wallet hook used by both withdraw sub-forms ────────────────────────
function useWallet() {
  return useQuery<WalletData>({
    queryKey: ["wallet"],
    queryFn: () => fetch("/api/wallet", { credentials: "include" }).then(r => r.json()),
    refetchInterval: 8000,
  });
}

// ── USDT Crypto withdrawal sub-form ──────────────────────────────────────────
function CryptoWithdrawForm({ wallet }: { wallet: WalletData | undefined }) {
  const [amount,     setAmount]     = useState("");
  const [address,    setAddress]    = useState("");
  const [submitting, setSubmitting] = useState(false);
  const { toast } = useToast();
  const qc = useQueryClient();

  const parsedAmount  = parseFloat(amount) || 0;
  const isValidAmount = parsedAmount >= MIN_WITHDRAW;
  const totalDeducted = parsedAmount + TX_FEE;

  const availableFunds = wallet
    ? (wallet.margin > 0 ? Math.min(wallet.balance, wallet.freeMargin) : wallet.balance)
    : null;
  const hasEnough = availableFunds !== null ? availableFunds >= totalDeducted : true;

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
      toast({ title: "Withdrawal Requested", description: `$${parsedAmount.toFixed(2)} locked. Total deducted: $${totalDeducted.toFixed(2)} (inc. $${TX_FEE} fee). Admin processes within 1–24 hrs.` });
      qc.invalidateQueries({ queryKey: getGetTransactionsQueryKey() });
      qc.invalidateQueries({ queryKey: ["wallet"] });
      setAmount(""); setAddress("");
    } catch (e: unknown) {
      toast({ title: "Error", description: (e as Error).message, variant: "destructive" });
    } finally { setSubmitting(false); }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <Bitcoin className="h-4 w-4 text-yellow-400" />Withdraw USDT (TRC20)
      </div>

      <MarginSummary wallet={wallet} amount={parsedAmount} />

      <div>
        <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">Amount (USD)</label>
        <div className="relative mt-1.5">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground font-mono text-sm">$</span>
          <input type="text" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
            placeholder={`Min. ${MIN_WITHDRAW}.00`}
            className={`w-full h-10 rounded-md border bg-muted/50 pl-7 pr-4 font-mono text-sm focus:outline-none transition-colors ${isValidAmount && !hasEnough ? "border-destructive" : "border-border focus:border-primary"}`} />
        </div>
        <div className="flex gap-1.5 mt-2 flex-wrap">
          {[10, 50, 100, 250, 500].map(q => (
            <button key={q} onClick={() => setAmount(String(q))}
              className="text-xs px-2.5 py-1 rounded border border-border hover:border-primary hover:text-primary transition-colors">${q}</button>
          ))}
        </div>
      </div>

      <div>
        <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">Your USDT TRC20 Address</label>
        <input type="text" value={address} onChange={e => setAddress(e.target.value)}
          placeholder="TRC20 address starting with T..."
          className="mt-1.5 w-full h-10 rounded-md border border-border bg-muted/50 px-3 font-mono text-sm focus:outline-none focus:border-primary" />
        <p className="text-[11px] text-muted-foreground mt-1">Double-check your address — crypto transfers are irreversible.</p>
      </div>

      {isValidAmount && <FeeNote type="withdraw" amount={parsedAmount} />}
      {isValidAmount && !hasEnough && (
        <div className="flex items-start gap-2 rounded-md bg-destructive/10 border border-destructive/30 px-3 py-2 text-xs text-destructive">
          <XCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          <span>
            {wallet && wallet.margin > 0
              ? `Insufficient free margin. Need $${totalDeducted.toFixed(2)}, free margin: $${wallet.freeMargin.toFixed(2)}. Close open positions to release funds.`
              : `Insufficient balance. Need $${totalDeducted.toFixed(2)}, available: $${(availableFunds ?? 0).toFixed(2)}.`}
          </span>
        </div>
      )}

      <WithdrawSummaryTable amount={parsedAmount} currency="USDT" />

      <WithdrawDisclaimer />

      <button onClick={handleSubmit} disabled={submitting || !isValidAmount || !address.trim() || !hasEnough}
        className="w-full h-11 rounded-md bg-destructive text-destructive-foreground font-semibold text-sm hover:bg-destructive/90 disabled:opacity-50 transition-colors flex items-center justify-center gap-2">
        {submitting ? <><div className="h-4 w-4 border-2 border-destructive-foreground border-t-transparent rounded-full animate-spin" />Processing…</>
          : `Withdraw $${isValidAmount ? parsedAmount.toFixed(2) : "0.00"} USDT`}
      </button>
    </div>
  );
}

// ── Whish Money withdrawal sub-form ──────────────────────────────────────────
function WhishWithdrawForm({ wallet }: { wallet: WalletData | undefined }) {
  const [amount,    setAmount]    = useState("");
  const [phone,     setPhone]     = useState("");
  const [fullName,  setFullName]  = useState("");
  const [submitting,setSubmitting]= useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const { toast } = useToast();
  const qc = useQueryClient();

  const parsedAmount  = parseFloat(amount) || 0;
  const isValidAmount = parsedAmount >= MIN_WITHDRAW;
  const totalDeducted = parsedAmount + TX_FEE;

  // Lebanese phone basic validation: starts with +961 or 0, ≥8 digits
  const cleanPhone = phone.replace(/\s+/g, "");
  const phoneValid = /^(\+961|0)(3|70|71|76|78|79|81)\d{6}$/.test(cleanPhone);

  const availableFunds = wallet
    ? (wallet.margin > 0 ? Math.min(wallet.balance, wallet.freeMargin) : wallet.balance)
    : null;
  const hasEnough = availableFunds !== null ? availableFunds >= totalDeducted : true;

  const handleSubmit = async () => {
    if (!isValidAmount) { toast({ title: "Invalid amount", description: `Minimum $${MIN_WITHDRAW}.`, variant: "destructive" }); return; }
    if (!phoneValid)    { toast({ title: "Invalid phone", description: "Enter a valid Lebanese mobile number (e.g. +961 81 059 623).", variant: "destructive" }); return; }
    if (!fullName.trim()){ toast({ title: "Name required", description: "Enter the full name matching the Whish account.", variant: "destructive" }); return; }
    setSubmitting(true);
    try {
      const res = await fetch("/api/transactions/withdraw", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          method: "whish_money", amount: parsedAmount,
          recipientPhone: cleanPhone, recipientName: fullName.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed");
      qc.invalidateQueries({ queryKey: getGetTransactionsQueryKey() });
      qc.invalidateQueries({ queryKey: ["wallet"] });
      setConfirmed(true);
      setAmount(""); setPhone(""); setFullName("");
    } catch (e: unknown) {
      toast({ title: "Error", description: (e as Error).message, variant: "destructive" });
    } finally { setSubmitting(false); }
  };

  if (confirmed) {
    return (
      <div className="rounded-xl p-6 text-center space-y-4"
        style={{ background: "linear-gradient(135deg,#00b06b0d,#f7941d0d)", border: "1px solid #00b06b44" }}>
        <div className="h-14 w-14 rounded-full flex items-center justify-center mx-auto"
          style={{ background: "linear-gradient(135deg,#00b06b,#f7941d)" }}>
          <CheckCircle className="h-7 w-7 text-white" />
        </div>
        <div>
          <p className="text-base font-bold text-foreground">Request Received</p>
          <p className="text-sm text-muted-foreground mt-1 leading-relaxed">
            Your withdrawal of <strong className="text-foreground">${parsedAmount > 0 ? (parsedAmount - TX_FEE).toFixed(2) : "—"}</strong> via Whish Money has been submitted.
          </p>
        </div>
        <div className="rounded-lg p-3 text-xs text-left space-y-1"
          style={{ background: "#00b06b10", border: "1px solid #00b06b33", color: "#00b06b" }}>
          <p className="font-semibold" style={{ color: "#00b06b" }}>What happens next:</p>
          <p>• Admin will verify and process your request within <strong>24 hours</strong></p>
          <p>• You will receive the <strong>Whish Reference Number</strong> via SMS or Email</p>
          <p>• Use that reference to collect your cash at any Whish agent or via the app</p>
        </div>
        <button onClick={() => setConfirmed(false)}
          className="text-xs text-muted-foreground hover:text-foreground underline transition-colors">
          Submit another request
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <div className="h-5 w-5 rounded-full flex items-center justify-center text-xs font-black text-white"
            style={{ background: "linear-gradient(135deg,#00b06b,#f7941d)" }}>W</div>
          Withdraw via Whish Money
        </div>
        <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full"
          style={{ background: "#00b06b18", border: "1px solid #00b06b55", color: "#00b06b" }}>
          <BadgeCheck className="h-3 w-3" />Lebanon Only
        </span>
      </div>

      <MarginSummary wallet={wallet} amount={parsedAmount} />

      {/* Amount */}
      <div>
        <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">Amount (USD)</label>
        <div className="relative mt-1.5">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground font-mono text-sm">$</span>
          <input type="text" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
            placeholder={`Min. ${MIN_WITHDRAW}.00`}
            className={`w-full h-10 rounded-md border bg-muted/50 pl-7 pr-4 font-mono text-sm focus:outline-none transition-colors ${isValidAmount && !hasEnough ? "border-destructive" : "border-border focus:border-primary"}`} />
        </div>
        <div className="flex gap-1.5 mt-2 flex-wrap">
          {[10, 50, 100, 200, 500].map(q => (
            <button key={q} onClick={() => setAmount(String(q))}
              className="text-xs px-2.5 py-1 rounded border transition-colors"
              style={{ borderColor: "#00b06b33" }}>
              ${q}
            </button>
          ))}
        </div>
      </div>

      {isValidAmount && <FeeNote type="withdraw" amount={parsedAmount} />}
      {isValidAmount && !hasEnough && (
        <div className="flex items-start gap-2 rounded-md bg-destructive/10 border border-destructive/30 px-3 py-2 text-xs text-destructive">
          <XCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          <span>
            {wallet && wallet.margin > 0
              ? `Insufficient free margin. Need $${totalDeducted.toFixed(2)}, free margin: $${wallet.freeMargin.toFixed(2)}. Close open positions first.`
              : `Insufficient balance. Need $${totalDeducted.toFixed(2)}, available: $${(availableFunds ?? 0).toFixed(2)}.`}
          </span>
        </div>
      )}

      {/* Recipient Phone */}
      <div>
        <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider flex items-center gap-1.5">
          Recipient Phone Number
          <span className="text-red-400 normal-case font-normal">(required)</span>
        </label>
        <input type="tel" value={phone} onChange={e => setPhone(e.target.value)}
          placeholder="+961 81 059 623"
          className={`mt-1.5 w-full h-10 rounded-md border bg-muted/50 px-3 font-mono text-sm focus:outline-none transition-colors ${phone && !phoneValid ? "border-red-500/60" : "border-border focus:border-primary"}`} />
        {phone && !phoneValid && (
          <p className="text-[11px] text-red-400 mt-1">Must be a valid Lebanese mobile number (+961 or 0, prefix 03/70/71/76/78/79/81)</p>
        )}
        {phone && phoneValid && (
          <p className="text-[11px] text-emerald-400 mt-1 flex items-center gap-1"><CheckCircle className="h-3 w-3" />Valid Lebanese number</p>
        )}
      </div>

      {/* Recipient Full Name */}
      <div>
        <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider flex items-center gap-1.5">
          Full Name (matching official ID)
          <span className="text-red-400 normal-case font-normal">(required)</span>
        </label>
        <input type="text" value={fullName} onChange={e => setFullName(e.target.value)}
          placeholder="e.g. Ahmad Khalil"
          className="mt-1.5 w-full h-10 rounded-md border border-border bg-muted/50 px-3 text-sm focus:outline-none focus:border-primary" />
        <p className="text-[11px] text-muted-foreground mt-1">Must match the name registered on your Whish account / official ID.</p>
      </div>

      <WithdrawSummaryTable amount={parsedAmount} currency="USD" />

      {/* Notice */}
      <div className="rounded-md p-3 text-xs space-y-1"
        style={{ background: "#00b06b08", border: "1px solid #00b06b33" }}>
        <p className="font-semibold" style={{ color: "#00b06b" }}>📋 What happens after you submit:</p>
        <p className="text-muted-foreground">• Funds are <strong className="text-foreground">locked immediately</strong> from your balance</p>
        <p className="text-muted-foreground">• Admin reviews and processes within <strong className="text-foreground">24 hours</strong></p>
        <p className="text-muted-foreground">• You'll receive the <strong className="text-foreground">Whish Reference Number</strong> via SMS/Email</p>
        <p className="text-muted-foreground">• If rejected, funds are <strong className="text-foreground">fully refunded</strong></p>
      </div>

      <button onClick={handleSubmit}
        disabled={submitting || !isValidAmount || !phoneValid || !fullName.trim() || !hasEnough}
        className="w-full h-11 rounded-md font-semibold text-sm disabled:opacity-50 transition-colors flex items-center justify-center gap-2 text-white"
        style={{ background: "linear-gradient(90deg,#00b06b,#f7941d)" }}>
        {submitting
          ? <><Loader2 className="h-4 w-4 animate-spin" />Processing…</>
          : `Withdraw $${isValidAmount ? parsedAmount.toFixed(2) : "0.00"} via Whish`}
      </button>
    </div>
  );
}

// ── Shared sub-components ─────────────────────────────────────────────────────
function MarginSummary({ wallet, amount }: { wallet: WalletData | undefined; amount: number }) {
  if (!wallet) return null;
  const hasOpenTrades  = wallet.margin > 0;
  const availableFunds = hasOpenTrades ? Math.min(wallet.balance, wallet.freeMargin) : wallet.balance;
  return (
    <div className="rounded-md border border-border bg-muted/30 overflow-hidden">
      <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-border">
        {[
          { label: "Balance",      value: `$${wallet.balance.toFixed(2)}`,     cls: "text-foreground" },
          { label: "Equity",       value: `$${wallet.equity.toFixed(2)}`,      cls: wallet.equity >= wallet.balance ? "text-emerald-400" : "text-red-400" },
          { label: "Used Margin",  value: `$${wallet.margin.toFixed(2)}`,      cls: "text-foreground" },
          { label: "Free Margin",  value: `$${wallet.freeMargin.toFixed(2)}`,  cls: wallet.freeMargin < 0 ? "text-destructive" : "text-foreground" },
        ].map(r => (
          <div key={r.label} className="flex flex-col items-center py-2 px-1 text-center">
            <span className="text-[9px] text-muted-foreground uppercase tracking-wider font-medium">{r.label}</span>
            <span className={`text-xs font-bold font-mono mt-0.5 ${r.cls}`}>{r.value}</span>
          </div>
        ))}
      </div>
      {hasOpenTrades && (
        <div className="border-t border-border px-3 py-1.5 text-[11px] flex items-center gap-1.5"
          style={{ background: "#f7941d08", color: "#f7941d99" }}>
          <AlertCircle className="h-3 w-3 shrink-0" style={{ color: "#f7941d" }} />
          <span>
            You have open trades — withdrawable limit is your <strong style={{ color: "#f7941d" }}>
              {amount > 0 ? (availableFunds >= amount + TX_FEE ? "free margin ✓" : "free margin (insufficient)") : "free margin"}
            </strong> (${availableFunds.toFixed(2)})
          </span>
        </div>
      )}
    </div>
  );
}

function WithdrawSummaryTable({ amount, currency }: { amount: number; currency: string }) {
  if (amount < MIN_WITHDRAW) return null;
  const totalDeducted = amount + TX_FEE;
  return (
    <div className="rounded-md border border-border divide-y divide-border text-xs">
      {[
        { label: "Withdrawal amount",           value: `$${amount.toFixed(2)} ${currency}`, cls: "" },
        { label: "Processing fee",              value: `−$${TX_FEE.toFixed(2)}`,            cls: "text-destructive" },
        { label: "Total deducted from balance", value: `$${totalDeducted.toFixed(2)}`,      cls: "font-bold text-foreground" },
      ].map(r => (
        <div key={r.label} className="flex justify-between items-center px-3 py-2">
          <span className="text-muted-foreground">{r.label}</span>
          <span className={`font-mono ${r.cls}`}>{r.value}</span>
        </div>
      ))}
    </div>
  );
}

function WithdrawDisclaimer() {
  return (
    <div className="rounded-md bg-yellow-500/5 border border-yellow-500/20 p-3 text-xs text-yellow-400/80 space-y-0.5">
      <p>• Funds are <strong>locked immediately</strong> upon submission</p>
      <p>• Processed within <strong>1–24 hours</strong> by admin</p>
      <p>• If rejected, funds are <strong>fully refunded</strong> to your balance</p>
    </div>
  );
}

// ── Withdraw Tab (method switcher) ────────────────────────────────────────────
function WithdrawTab() {
  const [wMethod, setWMethod] = useState<"crypto" | "whish">("crypto");
  const { data: wallet } = useWallet();

  return (
    <div className="space-y-5">
      <SecurityBadges />

      {/* Method switcher */}
      <div className="flex gap-1 p-1 bg-muted rounded-lg">
        <button onClick={() => setWMethod("crypto")}
          className={`flex-1 py-2 text-sm font-medium rounded-md flex items-center justify-center gap-2 transition-colors ${wMethod === "crypto" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>
          <Bitcoin className="h-4 w-4 text-yellow-400" />USDT (TRC20)
        </button>
        <button onClick={() => setWMethod("whish")}
          className={`flex-1 py-2 text-sm font-medium rounded-md flex items-center justify-center gap-2 transition-colors ${wMethod === "whish" ? "shadow-sm" : "hover:text-foreground"}`}
          style={wMethod === "whish"
            ? { background: "linear-gradient(90deg,#00b06b22,#f7941d22)", color: "#00b06b", boxShadow: "0 1px 3px #00b06b33" }
            : { color: "#00b06b99" }}>
          <span className="h-4 w-4 rounded-full flex items-center justify-center text-xs font-black text-white"
            style={{ background: "linear-gradient(135deg,#00b06b,#f7941d)" }}>W</span>
          Whish Money
        </button>
      </div>

      <div className="rounded-lg border bg-card p-5"
        style={{ borderColor: wMethod === "whish" ? "#00b06b33" : undefined }}>
        {wMethod === "crypto"
          ? <CryptoWithdrawForm wallet={wallet} />
          : <WhishWithdrawForm  wallet={wallet} />}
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
    <div className="space-y-3">
      {/* Legend */}
      <div className="flex flex-wrap gap-3 text-[11px] text-muted-foreground px-1">
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-yellow-400 inline-block" />Pending — awaiting admin review</span>
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-emerald-400 inline-block" />Confirmed — credited to balance</span>
        <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-red-400 inline-block" />Failed / Cancelled</span>
      </div>

      <div className="bg-card border border-border rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-muted-foreground bg-muted/50 border-b border-border">
              <tr>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 font-medium">Type</th>
                <th className="px-4 py-3 font-medium text-right">Amount</th>
                <th className="px-4 py-3 font-medium text-right">Net</th>
                <th className="px-4 py-3 font-medium">TXID</th>
                <th className="px-4 py-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {isLoading ? (
                <tr><td colSpan={6} className="p-8 text-center text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin mx-auto" /></td></tr>
              ) : !txs?.length ? (
                <tr>
                  <td colSpan={6} className="p-12 text-center text-muted-foreground">
                    <Wallet className="h-8 w-8 mx-auto mb-3 opacity-30" />
                    <div className="text-sm font-medium mb-1">No transactions yet</div>
                    <p className="text-xs">Your deposit and withdrawal history will appear here.</p>
                  </td>
                </tr>
              ) : (
                txs.map(tx => {
                  const fee    = (tx as { fee?: number }).fee ?? TX_FEE;
                  const txidRaw = (tx as { txid?: string | null }).txid;
                  const txidVerified = (tx as { txidVerified?: string | null }).txidVerified;
                  const net    = tx.type === "deposit" ? tx.amount - fee : tx.amount + fee;
                  return (
                    <tr key={tx.id} className="hover:bg-muted/30 transition-colors">
                      <td className="px-4 py-3 font-mono text-muted-foreground text-xs whitespace-nowrap">
                        {format(new Date(tx.createdAt), "MMM d, HH:mm")}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center gap-1 text-xs font-bold uppercase ${tx.type === "deposit" ? "text-success" : "text-destructive"}`}>
                          {tx.type === "deposit" ? <ArrowDownCircle className="h-3.5 w-3.5" /> : <ArrowUpCircle className="h-3.5 w-3.5" />}
                          {tx.type}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-right text-foreground">${tx.amount.toFixed(2)}</td>
                      <td className={`px-4 py-3 font-mono font-bold text-right text-xs ${tx.type === "deposit" ? "text-success" : "text-destructive"}`}>
                        {tx.type === "deposit" ? `+$${(tx.amount - fee).toFixed(2)}` : `−$${net.toFixed(2)}`}
                      </td>
                      <td className="px-4 py-3">
                        {txidRaw ? (
                          <div className="flex flex-col gap-1">
                            <div className="flex items-center gap-1.5">
                              <code className="text-[10px] font-mono text-muted-foreground">
                                {txidRaw.slice(0, 8)}…{txidRaw.slice(-6)}
                              </code>
                              <a
                                href={`https://tronscan.org/#/transaction/${txidRaw}`}
                                target="_blank" rel="noopener noreferrer"
                                className="text-blue-400 hover:text-blue-300 transition-colors"
                                title="View on TronScan"
                              >
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            </div>
                            <TxidVerifiedBadge status={txidVerified ?? null} />
                          </div>
                        ) : (
                          <span className="text-muted-foreground/40 text-xs">—</span>
                        )}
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
    </div>
  );
}

// ── Whish Money constants ─────────────────────────────────────────────────────
const WHISH_PHONE       = "+961 81 059 623";
const WHISH_ACCOUNT_NAME = "NovaTrade Lebanon";

// ── Whish Money Deposit Tab ───────────────────────────────────────────────────
function WhishDepositTab() {
  const [amount,     setAmount]     = useState("");
  const [reference,  setReference]  = useState("");
  const [screenshot, setScreenshot] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitted,  setSubmitted]  = useState(false);
  const { toast } = useToast();
  const qc = useQueryClient();

  const parsedAmount  = parseFloat(amount) || 0;
  const isValidAmount = parsedAmount >= MIN_DEPOSIT;

  const handleSubmit = async () => {
    if (!isValidAmount) {
      toast({ title: "Invalid amount", description: `Min $${MIN_DEPOSIT}.`, variant: "destructive" }); return;
    }
    if (!reference.trim()) {
      toast({ title: "Reference required", description: "Enter the Whish Transfer Number from your app.", variant: "destructive" }); return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/transactions/deposit", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          method:       "whish_money",
          amount:       parsedAmount,
          txid:         reference.trim(),
          screenshotUrl: screenshot,
          note:         `Whish Money deposit — Reference: ${reference.trim()}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed");
      toast({
        title: "Whish Deposit Submitted ⏳",
        description: `$${parsedAmount.toFixed(2)} is processing. Admin will review and credit $${(parsedAmount - TX_FEE).toFixed(2)} to your balance within 1–4 hours.`,
      });
      qc.invalidateQueries({ queryKey: getGetTransactionsQueryKey() });
      setSubmitted(true);
      setAmount(""); setReference(""); setScreenshot(null);
    } catch (e: unknown) {
      toast({ title: "Error", description: (e as Error).message, variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* ── Whish Money Header Banner ── */}
      <div className="rounded-xl overflow-hidden border"
        style={{ borderColor: "#00b06b44", background: "linear-gradient(135deg, #00b06b0d 0%, #f7941d0d 100%)" }}>
        <div className="flex items-center justify-between px-5 py-4">
          <div className="flex items-center gap-3">
            {/* Whish "W" logo */}
            <div className="h-12 w-12 rounded-full flex items-center justify-center font-black text-2xl shadow-lg flex-shrink-0"
              style={{ background: "linear-gradient(135deg, #00b06b, #f7941d)", color: "#fff" }}>
              W
            </div>
            <div>
              <div className="text-lg font-black tracking-tight" style={{ color: "#00b06b" }}>
                Whish <span style={{ color: "#f7941d" }}>Money</span>
              </div>
              <div className="text-xs text-muted-foreground">Lebanon's #1 digital wallet · Instant local transfers</div>
            </div>
          </div>
          {/* Verified Merchant badge */}
          <div className="flex flex-col items-end gap-1">
            <div className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold"
              style={{ background: "#00b06b18", border: "1px solid #00b06b66", color: "#00b06b" }}>
              <BadgeCheck className="h-3.5 w-3.5" />
              Verified Merchant
            </div>
            <div className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
              <MapPin className="h-3 w-3" style={{ color: "#f7941d" }} />Lebanon · Local Trust
            </div>
          </div>
        </div>

        {/* Account info strip */}
        <div className="px-5 py-3 border-t flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-6"
          style={{ borderColor: "#00b06b22", background: "#00b06b08" }}>
          <div className="flex items-center gap-2">
            <PhoneCall className="h-3.5 w-3.5 flex-shrink-0" style={{ color: "#00b06b" }} />
            <span className="text-xs text-muted-foreground">Send to:</span>
            <code className="text-sm font-bold font-mono text-foreground">{WHISH_PHONE}</code>
            <CopyButton value={WHISH_PHONE} />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">Account:</span>
            <span className="text-xs font-semibold text-foreground">{WHISH_ACCOUNT_NAME}</span>
          </div>
        </div>
      </div>

      {/* ── Trust badges ── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {[
          { icon: <Shield className="h-4 w-4" style={{ color: "#00b06b" }} />,    label: "Admin Reviewed",  sub: "Manual verification" },
          { icon: <Lock className="h-4 w-4" style={{ color: "#00b06b" }} />,      label: "Secure Channel",  sub: "Encrypted transfer" },
          { icon: <Smartphone className="h-4 w-4" style={{ color: "#f7941d" }} />,label: "Whish App/Agent", sub: "No extra app needed" },
          { icon: <BadgeCheck className="h-4 w-4" style={{ color: "#f7941d" }} />,label: "1–4 Hr Credit",   sub: "After admin approval" },
        ].map(b => (
          <div key={b.label} className="flex flex-col items-center justify-start gap-1.5 rounded-md border px-2 py-3 text-center h-full"
            style={{ borderColor: "#00b06b22", background: "#00b06b08" }}>
            <div className="flex items-center justify-center h-5">{b.icon}</div>
            <span className="text-[10px] font-bold text-foreground leading-tight">{b.label}</span>
            <span className="text-[9px] text-muted-foreground leading-tight">{b.sub}</span>
          </div>
        ))}
      </div>

      {/* ── Step-by-step guide ── */}
      <div className="rounded-lg border overflow-hidden"
        style={{ borderColor: "#00b06b33" }}>
        <div className="px-4 py-3 text-xs font-bold uppercase tracking-wider flex items-center gap-2"
          style={{ background: "linear-gradient(90deg,#00b06b18,#f7941d18)", color: "#00b06b" }}>
          <Info className="h-3.5 w-3.5" />How to deposit via Whish
        </div>
        <div className="divide-y" style={{ borderColor: "#00b06b22" }}>
          {[
            {
              n: "1", color: "#00b06b",
              title: "Open Whish App or visit any Whish Agent",
              desc:  "The Whish app is available on iOS & Android, or use any local Whish agent near you.",
            },
            {
              n: "2", color: "#f7941d",
              title: `Transfer the exact amount to ${WHISH_PHONE}`,
              desc:  `Send to account "${WHISH_ACCOUNT_NAME}" — ensure the number and name match exactly.`,
            },
            {
              n: "3", color: "#00b06b",
              title: "Copy the Transfer Reference Number",
              desc:  "After the transfer succeeds, copy the unique Transfer/Reference ID shown in your Whish app.",
            },
            {
              n: "4", color: "#f7941d",
              title: "Enter details below and submit",
              desc:  "Fill in the amount and paste your reference number. Your deposit will be reviewed and credited within 1–4 hours.",
            },
          ].map(step => (
            <div key={step.n} className="flex gap-3 px-4 py-3" style={{ background: "#00b06b04" }}>
              <div className="h-6 w-6 rounded-full flex items-center justify-center text-xs font-black flex-shrink-0 mt-0.5 text-white"
                style={{ background: step.color }}>
                {step.n}
              </div>
              <div>
                <p className="text-xs font-semibold text-foreground">{step.title}</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">{step.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* ── Deposit Form ── */}
      <div className="rounded-lg border bg-card p-5 space-y-4"
        style={{ borderColor: "#00b06b33" }}>
        <div className="text-sm font-semibold flex items-center gap-2">
          <div className="h-5 w-5 rounded-full flex items-center justify-center text-xs font-black text-white"
            style={{ background: "linear-gradient(135deg,#00b06b,#f7941d)" }}>W</div>
          Whish Money Deposit Form
        </div>

        {/* Amount */}
        <div>
          <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">Amount Sent (USD)</label>
          <input
            type="text" inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
            placeholder={`Min. ${MIN_DEPOSIT}`}
            className="mt-1.5 w-full h-10 rounded-md border border-border bg-muted/50 px-3 font-mono text-sm focus:outline-none transition-colors"
          />
          <div className="flex gap-1.5 mt-2 flex-wrap">
            {[10, 20, 50, 100, 200, 500].map(q => (
              <button key={q} onClick={() => setAmount(String(q))}
                className="text-xs px-2.5 py-1 rounded border border-border hover:text-foreground transition-colors"
                style={{ borderColor: "#00b06b33" }}>
                ${q}
              </button>
            ))}
          </div>
        </div>

        {isValidAmount && <FeeNote type="deposit" amount={parsedAmount} />}

        {/* Reference Number */}
        <div className="space-y-1.5">
          <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider flex items-center gap-1.5">
            Whish Transfer Reference Number
            <span className="text-red-400 normal-case font-normal">(required)</span>
          </label>
          <input
            type="text"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
            placeholder="e.g. WH-20240512-XXXXXXX"
            className="w-full h-10 rounded-md border bg-muted/50 px-3 font-mono text-sm focus:outline-none transition-colors"
            style={{ borderColor: reference.trim() ? "#00b06b66" : undefined }}
          />
          <p className="text-[11px] text-muted-foreground">
            Find this in your Whish app under <strong>Transaction History</strong> after the transfer completes.
          </p>
        </div>

        <ScreenshotPicker value={screenshot} onChange={setScreenshot} />

        {/* Warning */}
        <div className="rounded-md p-3 text-xs space-y-0.5"
          style={{ background: "#f7941d08", border: "1px solid #f7941d33", color: "#f7941d99" }}>
          <p style={{ color: "#f7941d" }} className="font-semibold">⚠ Important:</p>
          <p>• Transfer the <strong>exact amount</strong> listed above — no rounding</p>
          <p>• Use the <strong>phone number above</strong> — not an agent code</p>
          <p>• Incorrect references or wrong amounts will delay your deposit</p>
        </div>

        {/* Submit */}
        <button
          onClick={handleSubmit}
          disabled={submitting || !isValidAmount || !reference.trim()}
          className="w-full h-11 rounded-md font-semibold text-sm disabled:opacity-50 transition-colors flex items-center justify-center gap-2 text-white"
          style={{ background: "linear-gradient(90deg, #00b06b, #f7941d)" }}
        >
          {submitting
            ? <><Loader2 className="h-4 w-4 animate-spin" />Submitting…</>
            : <>Submit Whish Deposit</>}
        </button>

        {submitted && (
          <div className="rounded-md p-3 flex items-start gap-2 text-xs"
            style={{ background: "#00b06b10", border: "1px solid #00b06b44", color: "#00b06b" }}>
            <Clock className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            <span>
              <strong>Processing ⏳</strong> — Your deposit is under admin review. You'll receive ${isValidAmount ? (parsedAmount - TX_FEE).toFixed(2) : "0.00"} after the $1 fee once approved (typically 1–4 hours). Check your transaction history for updates.
            </span>
          </div>
        )}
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

  const TAB_LABELS: { key: Tab; label: string; icon: React.ReactNode; whish?: boolean }[] = [
    { key: "deposit",  label: "USDT Crypto", icon: <Bitcoin className="h-3.5 w-3.5" /> },
    { key: "whish",    label: "Whish Money", icon: <Smartphone className="h-3.5 w-3.5" />, whish: true },
    { key: "withdraw", label: "Withdraw",    icon: <ArrowUpCircle className="h-3.5 w-3.5" /> },
    { key: "history",  label: "History",     icon: <Clock className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="max-w-2xl mx-auto p-6 space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Wallet className="h-6 w-6 text-primary" />Cashier
        </h1>
        <p className="text-muted-foreground text-sm mt-1">
          Deposit or withdraw funds · <strong className="text-foreground">$1 processing fee</strong> per transaction · TXID auto-verified on-chain
        </p>
      </div>

      {/* Tab bar */}
      <div className="flex gap-1 p-1 bg-muted rounded-lg flex-wrap sm:flex-nowrap">
        {TAB_LABELS.map(({ key, label, icon, whish }) => (
          <button key={key} onClick={() => setTab(key)}
            className={`flex-1 py-2 text-xs sm:text-sm font-medium rounded-md transition-colors flex items-center justify-center gap-1.5 min-w-0 ${
              tab === key && !whish ? "bg-card text-foreground shadow-sm"
              : tab === key && whish ? "shadow-sm"
              : "text-muted-foreground hover:text-foreground"
            }`}
            style={tab === key && whish
              ? { background: "linear-gradient(90deg,#00b06b22,#f7941d22)", color: "#00b06b", boxShadow: "0 1px 3px #00b06b33" }
              : whish && tab !== key ? { color: "#00b06b99" }
              : {}
            }
          >
            {icon}
            <span className="truncate">{label}</span>
          </button>
        ))}
      </div>

      {tab === "deposit"  && <DepositTab />}
      {tab === "whish"    && <WhishDepositTab />}
      {tab === "withdraw" && <WithdrawTab />}
      {tab === "history"  && <HistoryTab />}

      {/* Support notice */}
      <div className="rounded-lg border border-border bg-muted/20 p-3 flex items-center gap-2 text-xs text-muted-foreground">
        <Info className="h-3.5 w-3.5 shrink-0 text-primary" />
        <span>
          Problems with your deposit?{" "}
          <a href="https://wa.me/96181059623" target="_blank" rel="noopener noreferrer"
            className="text-green-400 hover:underline font-medium">
            Contact our support team
          </a>{" "}
          and share your TXID for fastest resolution.
        </span>
      </div>
    </div>
  );
}
