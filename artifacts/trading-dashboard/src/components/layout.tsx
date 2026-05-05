import { Link, useLocation } from "wouter";
import { Activity, Clock, PieChart, LogOut, User, Wallet, ShieldCheck } from "lucide-react";
import { useGetWallet, getGetWalletQueryKey } from "@workspace/api-client-react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@workspace/replit-auth-web";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertsPanel } from "@/components/alerts-panel";
import { useTradingContext } from "@/contexts/trading-context";
import { useAlerts } from "@/hooks/use-alerts";
import { useToast } from "@/hooks/use-toast";
import type { PriceAlert } from "@/hooks/use-alerts";

export function Layout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { user, logout } = useAuth();
  const { toast } = useToast();

  // Single shared WebSocket connection via context
  const { prices, connected, activeSymbol } = useTradingContext();

  const { data: adminCheck } = useQuery({
    queryKey: ["admin-check"],
    queryFn: () => fetch("/api/admin/check", { credentials: "include" }).then(r => r.json()) as Promise<{ isAdmin: boolean }>,
    staleTime: 60_000,
  });

  const baseNav = [
    { href: "/", icon: Activity, label: "Terminal" },
    { href: "/history", icon: Clock, label: "History" },
    { href: "/summary", icon: PieChart, label: "Summary" },
    { href: "/cashier", icon: Wallet, label: "Cashier" },
  ];
  // Sidebar: only show Admin link to confirmed admins
  // Bottom nav: always show Admin Panel so it's reachable from mobile
  const sidebarItems = adminCheck?.isAdmin
    ? [...baseNav, { href: "/admin/transactions", icon: ShieldCheck, label: "Admin" }]
    : baseNav;
  const navItems = [...baseNav, { href: "/admin/transactions", icon: ShieldCheck, label: "Admin" }];

  const { data: wallet, isLoading } = useGetWallet({
    query: { queryKey: getGetWalletQueryKey(), refetchInterval: 2000 },
  });

  const handleAlertTrigger = (alert: PriceAlert) => {
    const dp = alert.price > 100 ? 2 : 5;
    toast({
      title: `🔔 Alert: ${alert.symbol}`,
      description: `${alert.symbol} ${alert.direction === "above" ? "reached" : "fell to"} ${alert.price.toFixed(dp)}${alert.label ? ` · ${alert.label}` : ""}`,
      duration: 8000,
    });
  };

  const { alerts, addAlert, removeAlert, clearTriggered } = useAlerts(
    prices,
    handleAlertTrigger,
  );

  const livePrice = prices[activeSymbol] ?? null;

  const displayName = user?.firstName
    ? `${user.firstName}${user.lastName ? ` ${user.lastName[0]}.` : ""}`
    : (user?.email?.split("@")[0] ?? "Trader");

  // Connection indicator label
  const connectedLabel = connected ? "Live" : "Reconnecting…";

  return (
    <div className="flex h-screen w-full flex-col md:flex-row bg-background text-foreground overflow-hidden">
      {/* Sidebar (Desktop) */}
      <aside className="hidden md:flex w-16 lg:w-64 flex-col border-r border-border bg-card">
        <div className="h-14 flex items-center justify-center lg:justify-start lg:px-6 border-b border-border">
          <Activity className="h-6 w-6 text-primary" />
          <span className="ml-3 font-bold text-lg hidden lg:block tracking-tight">TRADE PRO</span>
        </div>

        <nav className="flex-1 py-4 flex flex-col gap-2 px-2">
          {sidebarItems.map((item) => {
            const isActive = location === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center p-3 rounded-md transition-colors ${
                  isActive
                    ? "bg-primary/10 text-primary"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground"
                }`}
              >
                <item.icon className="h-5 w-5 shrink-0" />
                <span className="ml-3 font-medium hidden lg:block">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* User info + logout at bottom of sidebar */}
        <div className="border-t border-border p-2">
          <div className="flex items-center gap-3 p-2 rounded-md">
            <div className="h-8 w-8 rounded-full bg-primary/20 flex items-center justify-center shrink-0">
              {user?.profileImageUrl ? (
                <img
                  src={user.profileImageUrl}
                  alt=""
                  className="h-8 w-8 rounded-full object-cover"
                />
              ) : (
                <User className="h-4 w-4 text-primary" />
              )}
            </div>
            <div className="flex-1 min-w-0 hidden lg:block">
              <p className="text-sm font-medium truncate">{displayName}</p>
              <p className="text-xs text-muted-foreground truncate">{user?.email ?? ""}</p>
            </div>
            <button
              onClick={logout}
              title="Log out"
              className="hidden lg:flex shrink-0 p-1.5 rounded text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Top Bar + Main Content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <header className="h-14 flex shrink-0 items-center justify-between px-4 border-b border-border bg-card gap-4">
          <div className="flex items-center md:hidden">
            <Activity className="h-6 w-6 text-primary mr-2" />
            <span className="font-bold tracking-tight">TRADE PRO</span>
          </div>

          <div className="flex-1" />

          {/* Wallet Stats */}
          <div className="flex items-center gap-4 lg:gap-6 text-sm">
            {isLoading || !wallet ? (
              <div className="flex gap-4">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-4 w-24" />
              </div>
            ) : (
              <>
                {/* Balance — always visible on all screen sizes */}
                <div className="flex items-center gap-1.5 bg-muted/60 border border-border rounded-md px-3 py-1.5">
                  <span className="text-[10px] text-muted-foreground uppercase font-semibold tracking-wide hidden xs:inline">Balance</span>
                  <span className="text-[10px] text-muted-foreground uppercase font-semibold tracking-wide xs:hidden">Bal</span>
                  <span className="font-mono font-semibold text-sm text-foreground">${wallet.balance.toFixed(2)}</span>
                </div>

                {/* Equity — hidden on small screens */}
                <div className="hidden md:flex flex-col items-end">
                  <span className="text-[10px] text-muted-foreground uppercase font-semibold">Equity</span>
                  <span className="font-mono">${wallet.equity.toFixed(2)}</span>
                </div>

                {/* Floating P&L — always visible */}
                <div className="flex items-center gap-1.5 bg-muted/60 border border-border rounded-md px-3 py-1.5">
                  <span className="text-[10px] text-muted-foreground uppercase font-semibold tracking-wide hidden sm:inline">P&L</span>
                  <span
                    className={`font-mono font-bold text-sm ${
                      wallet.floatingPnl > 0
                        ? "text-success"
                        : wallet.floatingPnl < 0
                        ? "text-destructive"
                        : "text-muted-foreground"
                    }`}
                  >
                    {wallet.floatingPnl > 0 ? "+" : wallet.floatingPnl < 0 ? "-" : ""}
                    ${Math.abs(wallet.floatingPnl).toFixed(2)}
                  </span>
                </div>
              </>
            )}
          </div>

          {/* WebSocket status dot */}
          <div
            className="hidden sm:flex items-center gap-1.5 text-xs text-muted-foreground"
            title={connectedLabel}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                connected ? "bg-success animate-pulse" : "bg-destructive/60"
              }`}
            />
            <span className="hidden lg:inline">{connectedLabel}</span>
          </div>

          {/* Alerts bell */}
          <AlertsPanel
            alerts={alerts}
            activeSymbol={activeSymbol}
            liveBid={livePrice?.bid ?? null}
            onAdd={addAlert}
            onRemove={removeAlert}
            onClearTriggered={clearTriggered}
          />

          {/* Mobile logout */}
          <button
            onClick={logout}
            title="Log out"
            className="md:hidden p-2 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </header>

        <main className="flex-1 overflow-auto bg-background">{children}</main>
      </div>

      {/* Bottom Nav (Mobile) */}
      <nav className="md:hidden flex h-14 shrink-0 border-t border-border bg-card pb-safe">
        {navItems.map((item) => {
          const isActive = location === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex-1 flex flex-col items-center justify-center gap-1 ${
                isActive ? "text-primary" : "text-muted-foreground"
              }`}
            >
              <item.icon className="h-5 w-5" />
              <span className="text-[10px] font-medium">{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
