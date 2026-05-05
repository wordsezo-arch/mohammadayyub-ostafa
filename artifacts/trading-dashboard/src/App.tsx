import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Layout } from "@/components/layout";
import { useEffect, lazy, Suspense, Component } from "react";
import type { ReactNode, ErrorInfo } from "react";
import { useAuth, AuthProvider } from "@workspace/replit-auth-web";
import { TradingProvider } from "@/contexts/trading-context";
import { removeSplash } from "@/lib/splash";

// ── Lazy-loaded pages — each becomes its own JS chunk ─────────────────────────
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

// ── Page-level loading skeleton ───────────────────────────────────────────────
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

// ── Error boundary — catches lazy-chunk load failures & React render errors ───
interface EBState { error: Error | null }
class AppErrorBoundary extends Component<{ children: ReactNode }, EBState> {
  state: EBState = { error: null };

  static getDerivedStateFromError(error: Error): EBState {
    return { error };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Remove the splash so the error UI is visible
    removeSplash();
  }

  render() {
    if (!this.state.error) return this.props.children;
    const isChunkError =
      this.state.error.message.includes("Failed to fetch dynamically imported module") ||
      this.state.error.message.includes("Importing a module script failed") ||
      this.state.error.message.includes("Loading chunk");

    return (
      <div
        className="bg-background flex flex-col items-center justify-center px-6 text-center"
        style={{ minHeight: "100dvh" }}
      >
        <div className="p-3 rounded-xl bg-primary/10 border border-primary/20 mb-6">
          <svg width="32" height="32" viewBox="0 0 34 34" fill="none">
            <polyline points="2,26 11,16 20,20 31,8" stroke="#3b82f6" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
            <polyline points="24,4 31,8 27,15" stroke="#3b82f6" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </div>
        <h2 className="text-lg font-semibold text-foreground mb-2">
          {isChunkError ? "Could not connect" : "Something went wrong"}
        </h2>
        <p className="text-sm text-muted-foreground mb-6 max-w-xs leading-relaxed">
          {isChunkError
            ? "The app couldn't load over this connection. Make sure you're using the published URL, then tap Retry."
            : "An unexpected error occurred. Tap Retry to reload."}
        </p>
        <button
          onClick={() => window.location.reload()}
          className="px-6 py-3 rounded-xl bg-primary text-primary-foreground font-semibold text-sm active:opacity-80"
        >
          Retry
        </button>
      </div>
    );
  }
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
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
        <Route path="/reset-password" component={ResetPasswordPage} />
        <Route path="/terms"          component={TermsOfService}    />
        <Route path="/privacy"        component={PrivacyPolicy}     />
        <Route path="/risk-warning"   component={RiskWarningPage}   />

        <Route>
          <AuthGuard>
            <TradingProvider>
              <Switch>
                <Route path="/admin/transactions" component={AdminTransactions} />
                <Route path="/admin/users"        component={AdminUsers}        />
                <Route path="/admin/kyc"          component={AdminKyc}          />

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
    removeSplash();
  }, []);

  return (
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <TooltipProvider>
            <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, "")}>
              <Router />
            </WouterRouter>
            <Toaster />
          </TooltipProvider>
        </AuthProvider>
      </QueryClientProvider>
    </AppErrorBoundary>
  );
}

export default App;
