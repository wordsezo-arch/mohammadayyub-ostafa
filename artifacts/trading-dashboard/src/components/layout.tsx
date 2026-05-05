import { Link, useLocation } from "wouter";
import {
  Activity, Clock, PieChart, LogOut, User, Wallet,
  ShieldCheck, TrendingUp, Shield
} from "lucide-react";
import { useGetWallet, getGetWalletQueryKey } from "@workspace/api-client-react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@workspace/replit-auth-web";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertsPanel } from "@/components/alerts-panel";
import { Footer } from "@/components/footer";
import { TawkChat } from "@/components/tawk";
import { useTradingContext } from "@/contexts/trading-context";
import { useAlerts } from "@/hooks/use-alerts";
import { useToast } from "@/hooks/use-toast";
import type { PriceAlert } from "@/hooks/use-alerts";

interface KycStatus { status: "unverified" | "pending" | "approved" | "rejected" }

export function Layout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { user, logout } = useAuth();
  const { toast } = useToast();

  const { prices, connected, activeSymbol } = useTradingContext();

  const { data: adminCheck } = useQuery({
    queryKey: ["admin-check"],
    queryFn: () => fetch("/api/admin/check", { credentials: "include" }).then(r => r.json()) as Promise<{ isAdmin: boolean }>,
    staleTime: 60_000,
  });

  const { data: kycStatus } = useQuery<KycStatus>({
    queryKey: ["kyc-status"],
    queryFn: () => fetch("/api/kyc/status", { credentials: "include" }).then(r => r.json()),
    staleTime: 30_000,
  });

  const kycDotColor =
    kycStatus?.status === "approved"  ? "bg-emerald-500" :
    kycStatus?.status === "pending"   ? "bg-yellow-400 animate-pulse" :
    kycStatus?.status === "rejected"  ? "bg-red-500" :
                                         "bg-yellow-400 animate-pulse";
  const showKycDot = !adminCheck?.isAdmin && kycStatus?.status !== "approved";

  const baseNav = [
    { href: "/",        icon: Activity,     label: "Terminal" },
    { href: "/history", icon: Clock,        label: "History"  },
    { href: "/summary", icon: PieChart,     label: "Summary"  },
    { href: "/cashier", icon: Wallet,       label: "Cashier"  },
    { href: "/kyc",     icon: Shield,       label: "KYC",     dot: showKycDot },
  ];
  const adminItem = { href: "/admin/transactions", icon: ShieldCheck, label: "Admin", dot: false };
  const sidebarItems = adminCheck?.isAdmin ? [...baseNav, adminItem] : baseNav;
  const navItems     = adminCheck?.isAdmin ? [...baseNav, adminItem] : baseNav;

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

  const { alerts, addAlert, removeAlert, clearTriggered } = useAlerts(prices, handleAlertTrigger);
  const livePrice = prices[activeSymbol] ?? null;

  const displayName = user?.firstName
    ? `${user.firstName}${user.lastName ? ` ${user.lastName[0]}.` : ""}`
    : (user?.email?.split("@")[0] ?? "Trader");

  const connectedLabel = connected ? "Live" : "Reconnecting…";

  return (
    <div className="flex h-screen w-full flex-col md:flex-row bg-background text-foreground overflow-hidden">
      {/* Tawk.to live support */}
      <TawkChat />

      {/* Sidebar (Desktop) */}
      <aside className="hidden md:flex w-16 lg:w-64 flex-col border-r border-border bg-card">
        {/* Logo */}
        <div className="h-14 flex items-center justify-center lg:justify-start lg:px-5 border-b border-border gap-2.5">
          <div className="h-7 w-7 rounded-lg bg-primary flex items-center justify-center shrink-0">
            <TrendingUp className="h-4 w-4 text-primary-foreground" />
          </div>
          <span className="font-bold text-base hidden lg:block tracking-tight">
            Nova<span className="text-primary">Trade</span>
          </span>
        </div>

        <nav className="flex-1 py-4 flex flex-col gap-1 px-2">
          {sidebarItems.map((item) => {
            const isActive = location === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`relative flex items-center p-3 rounded-md transition-colors ${
                  isActive
                    ? "bg-primary/10 text-primary"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground"
                }`}
              >
                <item.icon className="h-5 w-5 shrink-0" />
                <span className="ml-3 font-medium hidden lg:block">{item.label}</span>
                {"dot" in item && item.dot && (
                  <span className={`absolute top-2 left-2 lg:static lg:ml-auto h-2 w-2 rounded-full ${kycDotColor}`} />
                )}
              </Link>
            );
          })}
        </nav>

        {/* User info + logout */}
        <div className="border-t border-border p-2">
          <div className="flex items-center gap-3 p-2 rounded-md">
            <div className="h-8 w-8 rounded-full bg-primary/20 flex items-center justify-center shrink-0">
              {user?.profileImageUrl ? (
                <img src={user.profileImageUrl} alt="" className="h-8 w-8 rounded-full object-cover" />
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

      {/* Top Bar + Main Content + Footer */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <header className="h-14 flex shrink-0 items-center justify-between px-4 border-b border-border bg-card gap-4">
          {/* Mobile logo */}
          <div className="flex items-center md:hidden gap-2">
            <div className="h-6 w-6 rounded-md bg-primary flex items-center justify-center">
              <TrendingUp className="h-3.5 w-3.5 text-primary-foreground" />
            </div>
            <span className="font-bold tracking-tight text-sm">Nova<span className="text-primary">Trade</span></span>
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
                <div className="flex items-center gap-1.5 bg-muted/60 border border-border rounded-md px-3 py-1.5">
                  <span className="text-[10px] text-muted-foreground uppercase font-semibold tracking-wide hidden xs:inline">Balance</span>
                  <span className="text-[10px] text-muted-foreground uppercase font-semibold tracking-wide xs:hidden">Bal</span>
                  <span className="font-mono font-semibold text-sm text-foreground">${wallet.balance.toFixed(2)}</span>
                </div>
                <div className="hidden md:flex flex-col items-end">
                  <span className="text-[10px] text-muted-foreground uppercase font-semibold">Equity</span>
                  <span className="font-mono">${wallet.equity.toFixed(2)}</span>
                </div>
                <div className="flex items-center gap-1.5 bg-muted/60 border border-border rounded-md px-3 py-1.5">
                  <span className="text-[10px] text-muted-foreground uppercase font-semibold tracking-wide hidden sm:inline">P&amp;L</span>
                  <span className={`font-mono font-bold text-sm ${
                    wallet.floatingPnl > 0 ? "text-success" : wallet.floatingPnl < 0 ? "text-destructive" : "text-muted-foreground"
                  }`}>
                    {wallet.floatingPnl > 0 ? "+" : wallet.floatingPnl < 0 ? "-" : ""}
                    ${Math.abs(wallet.floatingPnl).toFixed(2)}
                  </span>
                </div>
              </>
            )}
          </div>

          {/* WS status */}
          <div className="hidden sm:flex items-center gap-1.5 text-xs text-muted-foreground" title={connectedLabel}>
            <span className={`h-2 w-2 rounded-full ${connected ? "bg-success animate-pulse" : "bg-destructive/60"}`} />
            <span className="hidden lg:inline">{connectedLabel}</span>
          </div>

          <AlertsPanel
            alerts={alerts}
            activeSymbol={activeSymbol}
            liveBid={livePrice?.bid ?? null}
            onAdd={addAlert}
            onRemove={removeAlert}
            onClearTriggered={clearTriggered}
          />

          <button
            onClick={logout}
            title="Log out"
            className="md:hidden p-2 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </header>

        <main className="flex-1 overflow-auto bg-background">{children}</main>

        {/* Footer: desktop-only — hides on mobile to preserve trading screen space */}
        <div className="hidden md:block shrink-0">
          <Footer />
        </div>
      </div>

      {/* Bottom Nav (Mobile) */}
      <nav className="md:hidden flex h-14 shrink-0 border-t border-border bg-card pb-safe">
        {navItems.map((item) => {
          const isActive = location === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`relative flex-1 flex flex-col items-center justify-center gap-1 ${
                isActive ? "text-primary" : "text-muted-foreground"
              }`}
            >
              <item.icon className="h-5 w-5" />
              <span className="text-[10px] font-medium">{item.label}</span>
              {"dot" in item && item.dot && (
                <span className={`absolute top-1 right-1/4 h-1.5 w-1.5 rounded-full ${kycDotColor}`} />
              )}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
