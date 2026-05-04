import { Activity, TrendingUp, Shield, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@workspace/replit-auth-web";

export default function LoginPage() {
  const { login } = useAuth();

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-md">

        {/* Logo */}
        <div className="flex items-center justify-center gap-3 mb-8">
          <div className="p-2 rounded-lg bg-primary/10">
            <Activity className="h-8 w-8 text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">TRADE PRO</h1>
            <p className="text-xs text-muted-foreground">Professional Trading Dashboard</p>
          </div>
        </div>

        {/* Card */}
        <div className="rounded-xl border border-border bg-card p-8 shadow-xl">
          <div className="mb-6 text-center">
            <h2 className="text-xl font-semibold mb-2">Welcome back</h2>
            <p className="text-sm text-muted-foreground">
              Sign in to access your trading terminal, live market data, and portfolio.
            </p>
          </div>

          {/* Features */}
          <div className="space-y-3 mb-8">
            {[
              { icon: TrendingUp, text: "Live OHLC candlestick charts with real-time WebSocket data" },
              { icon: Zap,        text: "Instant order execution with SL/TP and risk/reward preview" },
              { icon: Shield,     text: "Secure session management — your trades saved to database" },
            ].map(({ icon: Icon, text }) => (
              <div key={text} className="flex items-start gap-3 text-sm text-muted-foreground">
                <Icon className="h-4 w-4 mt-0.5 shrink-0 text-primary" />
                <span>{text}</span>
              </div>
            ))}
          </div>

          <Button
            className="w-full h-11 text-base font-semibold"
            onClick={login}
          >
            Log in to continue
          </Button>

          <p className="mt-4 text-center text-xs text-muted-foreground">
            Secure authentication · Session expires in 7 days
          </p>
        </div>

        {/* Live ticker strip */}
        <div className="mt-6 flex items-center justify-center gap-6 text-xs text-muted-foreground">
          {["XAUUSD", "EURUSD", "BTCUSD"].map((sym) => (
            <span key={sym} className="font-mono">{sym} <span className="text-success">●</span> LIVE</span>
          ))}
        </div>
      </div>
    </div>
  );
}
