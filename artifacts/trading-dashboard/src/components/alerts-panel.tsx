import { useState } from "react";
import { Bell, BellRing, Plus, Trash2, X, TrendingUp, TrendingDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import type { PriceAlert } from "@/hooks/use-alerts";

interface AlertsPanelProps {
  alerts: PriceAlert[];
  activeSymbol: string;
  liveBid: number | null;
  onAdd: (symbol: string, price: number, direction: "above" | "below", label?: string) => void;
  onRemove: (id: string) => void;
  onClearTriggered: () => void;
}

const SYMBOLS = ["XAUUSD", "EURUSD", "GBPUSD", "USDJPY", "BTCUSD", "XAGUSD"];

export function AlertsPanel({
  alerts, activeSymbol, liveBid,
  onAdd, onRemove, onClearTriggered,
}: AlertsPanelProps) {
  const [open, setOpen] = useState(false);
  const [symbol, setSymbol] = useState(activeSymbol);
  const [price, setPrice] = useState("");
  const [direction, setDirection] = useState<"above" | "below">("above");
  const [label, setLabel] = useState("");

  const pending  = alerts.filter((a) => !a.triggered);
  const fired    = alerts.filter((a) =>  a.triggered);
  const hasFired = fired.length > 0;

  function handleAdd() {
    const p = parseFloat(price);
    if (!p || isNaN(p)) return;
    onAdd(symbol, p, direction, label.trim() || undefined);
    setPrice("");
    setLabel("");
  }

  function prefillCurrent() {
    if (liveBid != null) setPrice(liveBid.toFixed(liveBid > 100 ? 2 : 5));
    setSymbol(activeSymbol);
  }

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button
          className="relative p-2 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          title="Price Alerts"
        >
          {hasFired
            ? <BellRing className="h-5 w-5 text-yellow-400 animate-bounce" />
            : <Bell className="h-5 w-5" />}
          {pending.length > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-0.5 rounded-full bg-primary text-[10px] font-bold text-primary-foreground flex items-center justify-center">
              {pending.length}
            </span>
          )}
        </button>
      </SheetTrigger>

      <SheetContent side="right" className="w-80 sm:w-96 flex flex-col gap-0 p-0">
        <SheetHeader className="px-4 py-4 border-b border-border shrink-0">
          <SheetTitle className="flex items-center gap-2">
            <Bell className="h-4 w-4" />
            Price Alerts
          </SheetTitle>
        </SheetHeader>

        {/* Add new alert */}
        <div className="p-4 border-b border-border space-y-3 shrink-0 bg-muted/30">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">New Alert</p>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs">Symbol</Label>
              <select
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                className="w-full h-9 rounded-md border border-border bg-background px-2 text-sm"
              >
                {SYMBOLS.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Direction</Label>
              <div className="grid grid-cols-2 h-9 rounded-md border border-border overflow-hidden">
                <button
                  onClick={() => setDirection("above")}
                  className={`flex items-center justify-center gap-1 text-xs font-medium transition-colors ${
                    direction === "above" ? "bg-success text-success-foreground" : "text-muted-foreground hover:bg-muted"
                  }`}
                >
                  <TrendingUp className="h-3 w-3" /> Above
                </button>
                <button
                  onClick={() => setDirection("below")}
                  className={`flex items-center justify-center gap-1 text-xs font-medium transition-colors ${
                    direction === "below" ? "bg-destructive text-destructive-foreground" : "text-muted-foreground hover:bg-muted"
                  }`}
                >
                  <TrendingDown className="h-3 w-3" /> Below
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <Label className="text-xs">Target Price</Label>
              {liveBid != null && symbol === activeSymbol && (
                <button onClick={prefillCurrent} className="text-xs text-primary hover:underline">
                  Use current ({liveBid.toFixed(liveBid > 100 ? 2 : 5)})
                </button>
              )}
            </div>
            <Input
              type="number" step="any" placeholder="0.00" value={price}
              onChange={(e) => setPrice(e.target.value)}
              className="font-mono"
              onKeyDown={(e) => e.key === "Enter" && handleAdd()}
            />
          </div>

          <div className="space-y-1">
            <Label className="text-xs">Label (optional)</Label>
            <Input
              placeholder="e.g. Resistance level"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleAdd()}
            />
          </div>

          <Button className="w-full" onClick={handleAdd} disabled={!price}>
            <Plus className="h-4 w-4 mr-2" /> Add Alert
          </Button>
        </div>

        {/* Alert list */}
        <div className="flex-1 overflow-y-auto">
          {alerts.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-40 text-muted-foreground text-sm gap-2">
              <Bell className="h-8 w-8 opacity-30" />
              <p>No alerts set</p>
              <p className="text-xs">Add an alert above to get notified when price crosses your target.</p>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {/* Active */}
              {pending.length > 0 && (
                <div>
                  <p className="px-4 py-2 text-xs font-semibold text-muted-foreground uppercase tracking-wide bg-muted/30">
                    Active ({pending.length})
                  </p>
                  {pending.map((alert) => (
                    <AlertRow key={alert.id} alert={alert} onRemove={onRemove} />
                  ))}
                </div>
              )}

              {/* Triggered */}
              {fired.length > 0 && (
                <div>
                  <div className="px-4 py-2 flex items-center justify-between bg-muted/30">
                    <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                      Triggered ({fired.length})
                    </p>
                    <button
                      onClick={onClearTriggered}
                      className="text-xs text-muted-foreground hover:text-destructive transition-colors flex items-center gap-1"
                    >
                      <Trash2 className="h-3 w-3" /> Clear all
                    </button>
                  </div>
                  {fired.map((alert) => (
                    <AlertRow key={alert.id} alert={alert} onRemove={onRemove} />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function AlertRow({ alert, onRemove }: { alert: PriceAlert; onRemove: (id: string) => void }) {
  const dp = alert.price > 100 ? 2 : 5;
  return (
    <div className={`px-4 py-3 flex items-center gap-3 group ${alert.triggered ? "opacity-50" : ""}`}>
      <div className={`shrink-0 p-1.5 rounded-md ${
        alert.direction === "above" ? "bg-success/15 text-success" : "bg-destructive/15 text-destructive"
      }`}>
        {alert.direction === "above"
          ? <TrendingUp className="h-3.5 w-3.5" />
          : <TrendingDown className="h-3.5 w-3.5" />}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline gap-2">
          <span className="font-bold text-sm">{alert.symbol}</span>
          <span className={`text-xs ${alert.direction === "above" ? "text-success" : "text-destructive"}`}>
            {alert.direction === "above" ? "≥" : "≤"} {alert.price.toFixed(dp)}
          </span>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          {alert.triggered && <span className="text-yellow-400 font-medium">✓ Triggered</span>}
          {!alert.triggered && alert.label && <span className="truncate">{alert.label}</span>}
          {!alert.triggered && !alert.label && (
            <span>{new Date(alert.createdAt).toLocaleTimeString()}</span>
          )}
        </div>
      </div>
      <button
        onClick={() => onRemove(alert.id)}
        className="opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded text-muted-foreground hover:text-destructive"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
