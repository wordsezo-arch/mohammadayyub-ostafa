import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Layout } from "@/components/layout";
import { useEffect } from "react";
import { useAuth } from "@workspace/replit-auth-web";
import { TradingProvider } from "@/contexts/trading-context";

import Terminal            from "@/pages/terminal";
import History             from "@/pages/history";
import Summary             from "@/pages/summary";
import Cashier             from "@/pages/cashier";
import KycPage             from "@/pages/kyc";
import AdminTransactions   from "@/pages/admin-transactions";
import AdminUsers          from "@/pages/admin-users";
import AdminKyc            from "@/pages/admin-kyc";
import LoginPage           from "@/pages/login";
import ResetPasswordPage   from "@/pages/reset-password";
import TermsOfService      from "@/pages/terms";
import PrivacyPolicy       from "@/pages/privacy";
import RiskWarningPage     from "@/pages/risk-warning";
import NotFound            from "@/pages/not-found";

const queryClient = new QueryClient();

function AuthGuard({ children }: { children: React.ReactNode }) {
  const { isLoading, isAuthenticated } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="flex flex-col items-center gap-4 text-muted-foreground">
          <div className="h-8 w-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
          <span className="text-sm">Loading…</span>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) return <LoginPage />;

  return <>{children}</>;
}

function Router() {
  return (
    <Switch>
      {/* Public routes — no auth required */}
      <Route path="/reset-password" component={ResetPasswordPage} />
      <Route path="/terms"          component={TermsOfService}   />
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
                    <Route path="/"             component={Terminal}  />
                    <Route path="/history"      component={History}   />
                    <Route path="/summary"      component={Summary}   />
                    <Route path="/cashier"      component={Cashier}   />
                    <Route path="/kyc"          component={KycPage}   />
                    <Route component={NotFound} />
                  </Switch>
                </Layout>
              </Route>
            </Switch>
          </TradingProvider>
        </AuthGuard>
      </Route>
    </Switch>
  );
}

function App() {
  useEffect(() => {
    document.documentElement.classList.add("dark");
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
