import { Link, useLocation } from "wouter";
import { Activity, Clock, PieChart, Wallet } from "lucide-react";
import { useGetWallet, getGetWalletQueryKey } from "@workspace/api-client-react";
import { Skeleton } from "@/components/ui/skeleton";

export function Layout({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();

  const navItems = [
    { href: "/", icon: Activity, label: "Terminal" },
    { href: "/history", icon: Clock, label: "History" },
    { href: "/summary", icon: PieChart, label: "Summary" },
  ];

  const { data: wallet, isLoading } = useGetWallet({
    query: {
      queryKey: getGetWalletQueryKey(),
      refetchInterval: 2000,
    },
  });

  return (
    <div className="flex h-screen w-full flex-col md:flex-row bg-background text-foreground overflow-hidden">
      {/* Sidebar (Desktop) */}
      <aside className="hidden md:flex w-16 lg:w-64 flex-col border-r border-border bg-card">
        <div className="h-14 flex items-center justify-center lg:justify-start lg:px-6 border-b border-border">
          <Activity className="h-6 w-6 text-primary" />
          <span className="ml-3 font-bold text-lg hidden lg:block tracking-tight">TRADE PRO</span>
        </div>
        <nav className="flex-1 py-4 flex flex-col gap-2 px-2">
          {navItems.map((item) => {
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
      </aside>

      {/* Top Bar + Main Content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Header / Wallet */}
        <header className="h-14 flex shrink-0 items-center justify-between px-4 border-b border-border bg-card">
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
                <div className="hidden sm:flex flex-col items-end">
                  <span className="text-[10px] text-muted-foreground uppercase font-semibold">Balance</span>
                  <span className="font-mono">${wallet.balance.toFixed(2)}</span>
                </div>
                <div className="hidden md:flex flex-col items-end">
                  <span className="text-[10px] text-muted-foreground uppercase font-semibold">Equity</span>
                  <span className="font-mono">${wallet.equity.toFixed(2)}</span>
                </div>
                <div className="flex flex-col items-end">
                  <span className="text-[10px] text-muted-foreground uppercase font-semibold">P&L</span>
                  <span
                    className={`font-mono font-bold ${
                      wallet.floatingPnl > 0
                        ? "text-success"
                        : wallet.floatingPnl < 0
                        ? "text-destructive"
                        : "text-muted-foreground"
                    }`}
                  >
                    {wallet.floatingPnl > 0 ? "+" : ""}
                    {wallet.floatingPnl.toFixed(2)}
                  </span>
                </div>
              </>
            )}
          </div>
        </header>

        {/* Main Content Area */}
        <main className="flex-1 overflow-auto bg-background">
          {children}
        </main>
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
