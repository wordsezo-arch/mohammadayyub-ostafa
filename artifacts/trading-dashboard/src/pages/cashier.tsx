import { useState } from "react";
import { Copy, CheckCheck, Wallet, CreditCard, Bitcoin, ArrowDownCircle, ArrowUpCircle, Clock, CheckCircle, XCircle, AlertCircle } from "lucide-react";
import { useGetTransactions, getGetTransactionsQueryKey, useCreateDeposit, useCreateWithdrawal } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";

const DEPOSIT_ADDRESS = "TQoHnbLvnx8YYBtmLDrKijFp9xWkTRAMZV";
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

function DepositTab() {
  const [method, setMethod] = useState<Method>("crypto_trc20");
  const [amount, setAmount] = useState("");
  const [cardNumber, setCardNumber] = useState("");
  const [expiry, setExpiry] = useState("");
  const [cvv, setCvv] = useState("");
  const { toast } = useToast();
  const qc = useQueryClient();
  const createDeposit = useCreateDeposit();

  const handleSubmit = () => {
    const amt = parseFloat(amount);
    if (!amount || isNaN(amt) || amt < MIN_DEPOSIT) {
      toast({ title: "Invalid amount", description: `Minimum deposit is $${MIN_DEPOSIT}.`, variant: "destructive" }); return;
    }
    const cardLast4 = method !== "crypto_trc20" ? cardNumber.replace(/\s/g, "").slice(-4) || undefined : undefined;
    createDeposit.mutate(
      { data: { method, amount: amt, cardLast4, note: method !== "crypto_trc20" ? `Card ending ${cardLast4}` : undefined } },
      {
        onSuccess: () => {
          toast({ title: "Deposit Submitted", description: `$${amt.toFixed(2)} deposit is pending review.` });
          qc.invalidateQueries({ queryKey: getGetTransactionsQueryKey() });
          setAmount(""); setCardNumber(""); setExpiry(""); setCvv("");
        },
        onError: () => toast({ title: "Error", description: "Could not submit deposit.", variant: "destructive" }),
      }
    );
  };

  return (
    <div className="space-y-6">
      {/* Method selector */}
      <div>
        <p className="text-xs text-muted-foreground uppercase font-semibold mb-3 tracking-wider">Select deposit method</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {([
            { id: "crypto_trc20",    label: "Binance / USDT", sub: "TRC20 Network", icon: Bitcoin },
            { id: "card_visa",       label: "Visa",           sub: "Instant deposit", icon: CreditCard },
            { id: "card_mastercard", label: "Mastercard",     sub: "Instant deposit", icon: CreditCard },
          ] as { id: Method; label: string; sub: string; icon: typeof Bitcoin }[]).map(m => (
            <button
              key={m.id}
              onClick={() => setMethod(m.id)}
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

      {/* Crypto TRC20 panel */}
      {method === "crypto_trc20" && (
        <div className="rounded-lg border border-border bg-card p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Bitcoin className="h-4 w-4 text-yellow-400" />
            Send USDT (TRC20) to this address
          </div>

          {/* Wallet address */}
          <div className="rounded-md bg-muted/50 border border-border p-3">
            <p className="text-[10px] text-muted-foreground uppercase font-semibold mb-1.5 tracking-wider">Deposit Address (TRC20)</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-sm font-mono break-all text-foreground">{DEPOSIT_ADDRESS}</code>
              <CopyButton value={DEPOSIT_ADDRESS} />
            </div>
          </div>

          {/* QR placeholder */}
          <div className="flex justify-center">
            <div className="h-36 w-36 rounded-lg border-2 border-dashed border-border flex flex-col items-center justify-center text-muted-foreground gap-2">
              <Bitcoin className="h-8 w-8 text-yellow-400/60" />
              <span className="text-[10px] text-center leading-tight">QR Code<br/>TRC20</span>
            </div>
          </div>

          <div className="rounded-md bg-yellow-500/5 border border-yellow-500/20 p-3 text-xs text-yellow-400 space-y-1">
            <p className="font-semibold">Important:</p>
            <ul className="list-disc list-inside space-y-0.5 text-yellow-400/80">
              <li>Only send USDT on the <strong>TRC20</strong> network</li>
              <li>Minimum deposit: <strong>${MIN_DEPOSIT} USDT</strong></li>
              <li>Deposits typically confirm in 1–3 minutes</li>
              <li>Sending any other token will result in permanent loss</li>
            </ul>
          </div>

          {/* Amount to confirm */}
          <div>
            <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">I'm depositing (USDT)</label>
            <div className="flex mt-1.5 gap-2">
              <input
                type="number"
                min={MIN_DEPOSIT}
                step="0.01"
                value={amount}
                onChange={e => setAmount(e.target.value)}
                placeholder={`Min. ${MIN_DEPOSIT}`}
                className="flex-1 h-10 rounded-md border border-border bg-muted/50 px-3 font-mono text-sm focus:outline-none focus:border-primary"
              />
              <button
                onClick={handleSubmit}
                disabled={createDeposit.isPending}
                className="h-10 px-5 rounded-md bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 disabled:opacity-50 transition-colors"
              >
                {createDeposit.isPending ? "Submitting…" : "Confirm Deposit"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Card panel */}
      {(method === "card_visa" || method === "card_mastercard") && (
        <div className="rounded-lg border border-border bg-card p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <CreditCard className="h-4 w-4 text-primary" />
            {method === "card_visa" ? "Visa" : "Mastercard"} Deposit
          </div>

          {/* Card preview */}
          <div className="rounded-xl bg-gradient-to-br from-primary/30 to-primary/5 border border-primary/20 p-5 h-44 flex flex-col justify-between">
            <div className="flex justify-between items-start">
              <Wallet className="h-7 w-7 text-primary/60" />
              <span className="text-xs font-bold tracking-widest text-muted-foreground uppercase">
                {method === "card_visa" ? "VISA" : "MASTERCARD"}
              </span>
            </div>
            <div>
              <p className="font-mono text-lg tracking-widest text-foreground/70">
                {cardNumber ? cardNumber.padEnd(19, "·").slice(0, 19) : "···· ····· ····· ····"}
              </p>
              <div className="flex justify-between mt-2">
                <span className="text-xs text-muted-foreground">VALID THRU {expiry || "MM/YY"}</span>
                <span className="text-xs text-muted-foreground font-mono">{cvv ? "···" : "CVV"}</span>
              </div>
            </div>
          </div>

          {/* Card fields */}
          <div className="grid grid-cols-1 gap-3">
            <div>
              <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">Card Number</label>
              <input
                type="text"
                maxLength={19}
                value={cardNumber}
                onChange={e => {
                  const v = e.target.value.replace(/\D/g, "").slice(0, 16);
                  setCardNumber(v.replace(/(.{4})/g, "$1 ").trim());
                }}
                placeholder="1234 5678 9012 3456"
                className="mt-1.5 w-full h-10 rounded-md border border-border bg-muted/50 px-3 font-mono text-sm focus:outline-none focus:border-primary"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">Expiry</label>
                <input
                  type="text"
                  maxLength={5}
                  value={expiry}
                  onChange={e => {
                    const v = e.target.value.replace(/\D/g, "").slice(0, 4);
                    setExpiry(v.length > 2 ? v.slice(0, 2) + "/" + v.slice(2) : v);
                  }}
                  placeholder="MM/YY"
                  className="mt-1.5 w-full h-10 rounded-md border border-border bg-muted/50 px-3 font-mono text-sm focus:outline-none focus:border-primary"
                />
              </div>
              <div>
                <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">CVV</label>
                <input
                  type="password"
                  maxLength={4}
                  value={cvv}
                  onChange={e => setCvv(e.target.value.replace(/\D/g, "").slice(0, 4))}
                  placeholder="···"
                  className="mt-1.5 w-full h-10 rounded-md border border-border bg-muted/50 px-3 font-mono text-sm focus:outline-none focus:border-primary"
                />
              </div>
            </div>
            <div>
              <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">Amount (USD)</label>
              <input
                type="number"
                min={MIN_DEPOSIT}
                step="0.01"
                value={amount}
                onChange={e => setAmount(e.target.value)}
                placeholder={`Min. $${MIN_DEPOSIT}`}
                className="mt-1.5 w-full h-10 rounded-md border border-border bg-muted/50 px-3 font-mono text-sm focus:outline-none focus:border-primary"
              />
            </div>
          </div>

          <div className="rounded-md bg-muted/30 border border-border p-3 text-xs text-muted-foreground">
            This is a demo interface. No real card processing occurs. Deposits are logged as pending for operator review.
          </div>

          <button
            onClick={handleSubmit}
            disabled={createDeposit.isPending || !cardNumber || !expiry || !cvv}
            className="w-full h-11 rounded-md bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 disabled:opacity-50 transition-colors"
          >
            {createDeposit.isPending ? "Submitting…" : `Deposit $${amount || "0.00"}`}
          </button>
        </div>
      )}
    </div>
  );
}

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
      {/* Method selector */}
      <div>
        <p className="text-xs text-muted-foreground uppercase font-semibold mb-3 tracking-wider">Select withdrawal method</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {([
            { id: "crypto_trc20",    label: "Binance / USDT", sub: "TRC20 Network", icon: Bitcoin },
            { id: "card_visa",       label: "Visa",           sub: "3–5 business days", icon: CreditCard },
            { id: "card_mastercard", label: "Mastercard",     sub: "3–5 business days", icon: CreditCard },
          ] as { id: Method; label: string; sub: string; icon: typeof Bitcoin }[]).map(m => (
            <button
              key={m.id}
              onClick={() => setMethod(m.id)}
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

      {/* Crypto withdrawal */}
      {method === "crypto_trc20" && (
        <div className="rounded-lg border border-border bg-card p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Bitcoin className="h-4 w-4 text-yellow-400" />
            Withdraw USDT (TRC20)
          </div>
          <div>
            <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">Your TRC20 Wallet Address</label>
            <input
              type="text"
              value={toAddress}
              onChange={e => setToAddress(e.target.value)}
              placeholder="T..."
              className="mt-1.5 w-full h-10 rounded-md border border-border bg-muted/50 px-3 font-mono text-sm focus:outline-none focus:border-primary"
            />
          </div>
          <div>
            <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">Amount (USDT)</label>
            <input
              type="number"
              min={MIN_WITHDRAW}
              step="0.01"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              placeholder={`Min. ${MIN_WITHDRAW}`}
              className="mt-1.5 w-full h-10 rounded-md border border-border bg-muted/50 px-3 font-mono text-sm focus:outline-none focus:border-primary"
            />
          </div>
          <div className="rounded-md bg-yellow-500/5 border border-yellow-500/20 p-3 text-xs text-yellow-400/80 space-y-0.5">
            <p>• Withdrawals are processed within <strong>1–24 hours</strong></p>
            <p>• Minimum withdrawal: <strong>${MIN_WITHDRAW} USDT</strong></p>
            <p>• Double-check your address — crypto transfers are irreversible</p>
          </div>
          <button
            onClick={handleSubmit}
            disabled={createWithdrawal.isPending}
            className="w-full h-11 rounded-md bg-destructive text-destructive-foreground font-semibold text-sm hover:bg-destructive/90 disabled:opacity-50 transition-colors"
          >
            {createWithdrawal.isPending ? "Submitting…" : "Request Withdrawal"}
          </button>
        </div>
      )}

      {/* Card withdrawal */}
      {(method === "card_visa" || method === "card_mastercard") && (
        <div className="rounded-lg border border-border bg-card p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <CreditCard className="h-4 w-4 text-primary" />
            {method === "card_visa" ? "Visa" : "Mastercard"} Withdrawal
          </div>
          <div className="grid grid-cols-1 gap-3">
            <div>
              <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">Card Number</label>
              <input
                type="text"
                maxLength={19}
                value={cardNumber}
                onChange={e => {
                  const v = e.target.value.replace(/\D/g, "").slice(0, 16);
                  setCardNumber(v.replace(/(.{4})/g, "$1 ").trim());
                }}
                placeholder="1234 5678 9012 3456"
                className="mt-1.5 w-full h-10 rounded-md border border-border bg-muted/50 px-3 font-mono text-sm focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">Expiry</label>
              <input
                type="text"
                maxLength={5}
                value={expiry}
                onChange={e => {
                  const v = e.target.value.replace(/\D/g, "").slice(0, 4);
                  setExpiry(v.length > 2 ? v.slice(0, 2) + "/" + v.slice(2) : v);
                }}
                placeholder="MM/YY"
                className="mt-1.5 w-full h-10 rounded-md border border-border bg-muted/50 px-3 font-mono text-sm focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground uppercase font-semibold tracking-wider">Amount (USD)</label>
              <input
                type="number"
                min={MIN_WITHDRAW}
                step="0.01"
                value={amount}
                onChange={e => setAmount(e.target.value)}
                placeholder={`Min. $${MIN_WITHDRAW}`}
                className="mt-1.5 w-full h-10 rounded-md border border-border bg-muted/50 px-3 font-mono text-sm focus:outline-none focus:border-primary"
              />
            </div>
          </div>
          <div className="rounded-md bg-muted/30 border border-border p-3 text-xs text-muted-foreground">
            Card withdrawals take 3–5 business days. This is a demo interface — no real funds are processed.
          </div>
          <button
            onClick={handleSubmit}
            disabled={createWithdrawal.isPending || !cardNumber || !expiry}
            className="w-full h-11 rounded-md bg-destructive text-destructive-foreground font-semibold text-sm hover:bg-destructive/90 disabled:opacity-50 transition-colors"
          >
            {createWithdrawal.isPending ? "Submitting…" : "Request Withdrawal"}
          </button>
        </div>
      )}
    </div>
  );
}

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
                      {tx.type === "deposit"
                        ? <ArrowDownCircle className="h-3.5 w-3.5" />
                        : <ArrowUpCircle className="h-3.5 w-3.5" />}
                      {tx.type}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">
                    <MethodLabel method={tx.method} />
                  </td>
                  <td className="px-4 py-3 text-xs text-muted-foreground font-mono max-w-[160px] truncate">
                    {tx.address ? tx.address : tx.cardLast4 ? `···· ${tx.cardLast4}` : tx.note ?? "—"}
                  </td>
                  <td className={`px-4 py-3 font-mono font-bold text-right ${
                    tx.type === "deposit" ? "text-success" : "text-destructive"
                  }`}>
                    {tx.type === "deposit" ? "+" : "-"}${tx.amount.toFixed(2)} {tx.currency}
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

export default function Cashier() {
  const [tab, setTab] = useState<Tab>("deposit");

  const tabs: { id: Tab; label: string; icon: typeof ArrowDownCircle }[] = [
    { id: "deposit",  label: "Deposit",  icon: ArrowDownCircle },
    { id: "withdraw", label: "Withdraw", icon: ArrowUpCircle },
    { id: "history",  label: "History",  icon: Clock },
  ];

  return (
    <div className="p-4 md:p-6 lg:p-8 max-w-3xl mx-auto w-full">
      <div className="mb-6">
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Wallet className="h-6 w-6 text-primary" />
          Cashier
        </h1>
        <p className="text-muted-foreground mt-1">Deposit or withdraw funds from your trading account</p>
      </div>

      {/* Tab bar */}
      <div className="flex gap-1 p-1 bg-muted rounded-lg mb-6">
        {tabs.map(t => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-md text-sm font-semibold transition-colors ${
              tab === t.id
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            <t.icon className="h-4 w-4" />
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
