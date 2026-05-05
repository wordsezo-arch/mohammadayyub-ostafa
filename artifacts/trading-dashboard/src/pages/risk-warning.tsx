import { Link } from "wouter";
import { ArrowLeft, TrendingUp, AlertTriangle } from "lucide-react";

export default function RiskWarningPage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-10 h-14 flex items-center justify-between px-5 border-b border-border bg-card">
        <div className="flex items-center gap-3">
          <div className="h-7 w-7 rounded-md bg-primary flex items-center justify-center">
            <TrendingUp className="h-4 w-4 text-primary-foreground" />
          </div>
          <span className="font-bold tracking-tight">Nova<span className="text-primary">Trade</span></span>
        </div>
        <Link href="/" className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft className="h-4 w-4" />Back to Platform
        </Link>
      </header>

      <main className="max-w-3xl mx-auto px-5 py-10 space-y-8">
        <div>
          <div className="flex items-center gap-3 mb-3">
            <div className="h-10 w-10 rounded-full bg-yellow-500/10 border border-yellow-500/30 flex items-center justify-center">
              <AlertTriangle className="h-5 w-5 text-yellow-400" />
            </div>
            <h1 className="text-3xl font-bold">Risk Warning</h1>
          </div>
          <p className="text-muted-foreground text-sm">Please read this risk warning carefully before trading on NovaTrade.</p>
        </div>

        {/* High-visibility warning box */}
        <div className="rounded-lg bg-yellow-500/10 border border-yellow-500/40 p-5">
          <p className="text-yellow-300 font-semibold text-base leading-relaxed">
            CFDs are complex instruments and come with a high risk of losing money rapidly due to leverage.{" "}
            <strong className="text-yellow-200">74–89% of retail investor accounts lose money when trading CFDs.</strong>{" "}
            You should consider whether you understand how CFDs work and whether you can afford to take the high risk of losing your money.
          </p>
        </div>

        <Section title="Understanding CFDs">
          A Contract for Difference (CFD) is a derivative instrument that allows you to speculate on the price movement of an underlying asset (such as a currency pair, commodity, or index) without owning the underlying asset. CFDs are leveraged products, meaning a small initial deposit can give you a much larger market exposure. This amplifies both potential profits and potential losses.
        </Section>

        <Section title="Leverage Risk">
          NovaTrade offers leverage of up to 500:1. While leverage can magnify your profits, it equally magnifies your losses. A small adverse market movement can result in the loss of your entire deposited capital, and in some cases more than your deposit. You should never trade with money you cannot afford to lose. Always use risk management tools such as Stop Loss orders.
        </Section>

        <Section title="Market Risk">
          Financial markets can be highly volatile. Prices can move rapidly in response to economic events, political developments, market sentiment, and other factors. These movements can be sudden and unpredictable, resulting in significant losses in a short period of time. There is no guarantee that any trade will be profitable.
        </Section>

        <Section title="Stop-Out Risk">
          NovaTrade applies an automatic stop-out mechanism at 50% margin level. When your equity falls to 50% of the required margin, your open positions may be automatically closed to prevent a negative balance. This is a risk management measure and does not guarantee protection against losses exceeding your deposit.
        </Section>

        <Section title="Execution Risk">
          During periods of high market volatility or low liquidity, orders may be executed at a price different from the requested price (slippage). There may also be delays in order execution. These factors can affect the outcome of your trades.
        </Section>

        <Section title="Currency Risk">
          If your account is denominated in a currency different from the underlying instrument, exchange rate fluctuations may affect the value of your positions and profits or losses.
        </Section>

        <Section title="Technology Risk">
          Trading on an electronic platform involves technology risks including system outages, internet connectivity issues, hardware failures, and software errors. These may prevent you from executing trades at the desired time or price. You should have contingency plans in place, such as telephone support.
        </Section>

        <Section title="Liquidity Risk">
          In certain market conditions, it may become difficult or impossible to liquidate a position at a reasonable price. This is particularly relevant during market openings, news releases, or periods of extreme volatility.
        </Section>

        <Section title="Crypto Deposit Risk">
          Deposits made via USDT (TRC20) or other cryptocurrency methods are subject to blockchain network risks including transaction delays, network congestion, and irreversibility of transactions. Sending funds to an incorrect wallet address will result in permanent loss. Always verify addresses carefully before sending.
        </Section>

        <Section title="Responsible Trading">
          We strongly encourage responsible trading. This includes: only trading with capital you can afford to lose; using Stop Loss orders on all positions; never trading under emotional distress; seeking professional financial advice if unsure; taking regular breaks from trading; and setting personal trading limits.
        </Section>

        <div className="rounded-md bg-muted/50 border border-border p-4 text-sm text-muted-foreground">
          This Risk Warning does not disclose all risks associated with trading. Before trading, ensure you fully understand the relevant markets, instruments, and risks. If in doubt, seek independent financial advice. By using NovaTrade, you confirm that you have read, understood, and accepted this Risk Warning.
        </div>

        <p className="text-xs text-muted-foreground">
          For support: <a href="https://wa.me/96181059623" className="text-primary hover:underline">WhatsApp +961 81 059 623</a>
        </p>
      </main>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-semibold text-foreground">{title}</h2>
      <p className="text-sm text-muted-foreground leading-relaxed">{children}</p>
    </section>
  );
}
