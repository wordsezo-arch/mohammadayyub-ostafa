import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Layout } from "@/components/layout";
import { useEffect, lazy, Suspense } from "react";
import { useAuth } from "@workspace/replit-auth-web";
import { TradingProvider } from "@/contexts/trading-context";

// ── Lazy-loaded pages — each becomes its own JS chunk ─────────────────────────
// Only downloaded when the user navigates to that route
const Terminal          = lazy(() => import("@/pages/terminal"));
const History           = lazy(() => import("@/pages/history"));
const Summary           = lazy(() => import("@/pages/summary"));
const Cashier           = lazy(() => import("@/pages/cashier"));
const KycPage           = lazy(() => import("@/pages/kyc"));
const AdminTransactions = lazy(() => import("@/pages/admin-transactions"));
const AdminUsers        = lazy(() => import("@/pages/admin-users"));
const AdminKyc          = lazy(() => import("@/pages/admin-kyc"));
const LoginPage         = lazy(() => import("@/pages/login"));
const ResetPasswordPage = lazy(() => import("@/pages/reset-password"));
const TermsOfService    = lazy(() => import("@/pages/terms"));
const PrivacyPolicy     = lazy(() => import("@/pages/privacy"));
const RiskWarningPage   = lazy(() => import("@/pages/risk-warning"));
const NotFound          = lazy(() => import("@/pages/not-found"));

// ── Shared page-level loading skeleton ────────────────────────────────────────
function PageLoader() {
  return (
    <div className="min-h-screen bg-background flex items-center justify-center">
      <div className="flex flex-col items-center gap-4">
        <div className="h-8 w-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
        <span className="text-xs text-muted-foreground tracking-wide">NovaTrade</span>
      </div>
    </div>
  );
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Don't retry on 4xx errors — avoids noisy waterfalls
      retry: (count, err: unknown) => {
        const status = (err as { status?: number })?.status;
        if (status && status >= 400 && status < 500) return false;
        return count < 2;
      },
      staleTime: 10_000,
    },
  },
});

function AuthGuard({ children }: { children: React.ReactNode }) {
  const { isLoading, isAuthenticated } = useAuth();

  if (isLoading) return <PageLoader />;

  if (!isAuthenticated) {
    return (
      <Suspense fallback={<PageLoader />}>
        <LoginPage />
      </Suspense>
    );
  }

  return <>{children}</>;
}

function Router() {
  return (
    <Suspense fallback={<PageLoader />}>
      <Switch>
        {/* Public routes — no auth required */}
        <Route path="/reset-password" component={ResetPasswordPage} />
        <Route path="/terms"          component={TermsOfService}    />
        <Route path="/privacy"        component={PrivacyPolicy}     />
        <Route path="/risk-warning"   component={RiskWarningPage}   />

        {/* Everything else requires authentication */}
        <Route>
          <AuthGuard>
            <TradingProvider>
              <Switch>
                {/* Admin pages — standalone layout */}
                <Route path="/admin/transactions" component={AdminTransactions} />
                <Route path="/admin/users"        component={AdminUsers}        />
                <Route path="/admin/kyc"          component={AdminKyc}          />

                {/* All other pages share the trading Layout */}
                <Route>
                  <Layout>
                    <Switch>
                      <Route path="/"        component={Terminal}  />
                      <Route path="/history" component={History}   />
                      <Route path="/summary" component={Summary}   />
                      <Route path="/cashier" component={Cashier}   />
                      <Route path="/kyc"     component={KycPage}   />
                      <Route component={NotFound} />
                    </Switch>
                  </Layout>
                </Route>
              </Switch>
            </TradingProvider>
          </AuthGuard>
        </Route>
      </Switch>
    </Suspense>
  );
}

function App() {
  useEffect(() => {
    document.documentElement.classList.add("dark");
    // Hide the inline splash screen once React takes over
    const splash = document.getElementById("splash");
    if (splash) {
      splash.style.opacity = "0";
      splash.style.transition = "opacity 0.25s ease";
      setTimeout(() => splash.remove(), 300);
    }
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
