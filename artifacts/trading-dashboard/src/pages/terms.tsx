import { Link } from "wouter";
import { ArrowLeft, TrendingUp } from "lucide-react";

export default function TermsOfService() {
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
          <h1 className="text-3xl font-bold mb-2">Terms of Service</h1>
          <p className="text-muted-foreground text-sm">Last updated: {new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}</p>
        </div>

        <Section title="1. Acceptance of Terms">
          By accessing or using the NovaTrade platform ("Platform", "Service"), you agree to be bound by these Terms of Service ("Terms"). If you do not agree to these Terms, do not use our Service. NovaTrade reserves the right to modify these Terms at any time. Continued use of the Platform constitutes acceptance of any revised Terms.
        </Section>

        <Section title="2. Eligibility">
          You must be at least 18 years of age and have full legal capacity to enter into binding contracts. By using our Service, you represent and warrant that you meet these requirements. The Service is not available to residents of jurisdictions where such services are restricted or prohibited by law.
        </Section>

        <Section title="3. Account Registration & KYC">
          To access trading services, you must create an account and complete our Know Your Customer (KYC) verification process. You agree to provide accurate, current, and complete information. We reserve the right to suspend or terminate accounts where we suspect fraudulent, misleading, or incomplete information. You are responsible for maintaining the confidentiality of your login credentials.
        </Section>

        <Section title="4. Trading Services">
          NovaTrade provides access to leveraged Contract for Difference (CFD) trading on Forex pairs, commodities, and indices. All trading is conducted electronically. Prices displayed are indicative and subject to market conditions. NovaTrade acts as the counterparty to all trades. The use of leverage can work against you as well as in your favor.
        </Section>

        <Section title="5. Deposits & Withdrawals">
          Deposits are accepted via USDT (TRC20) and Whish Money. Withdrawals are processed within 1–24 hours following admin review. NovaTrade reserves the right to delay withdrawals pending compliance checks. Minimum deposit and withdrawal amounts apply as displayed in the Cashier section. All fees are disclosed prior to transaction confirmation.
        </Section>

        <Section title="6. Risk Acknowledgment">
          You acknowledge that trading CFDs and leveraged financial instruments carries a high degree of risk. You may lose some or all of your deposited funds. You confirm that: (a) you understand the nature and risks of leveraged trading; (b) you are financially able to bear the risk of loss; (c) trading is suitable for your investment objectives and financial situation. Past performance is not a guarantee of future results.
        </Section>

        <Section title="7. Prohibited Conduct">
          You agree not to: (a) use the Platform for money laundering or any illegal activity; (b) use automated trading systems or bots without prior written approval; (c) attempt to manipulate prices or exploit system errors; (d) share account access with third parties; (e) engage in abusive trading strategies such as scalping or arbitrage that exploit platform latency.
        </Section>

        <Section title="8. Intellectual Property">
          All content on the NovaTrade Platform, including software, design, text, graphics, and logos, is the exclusive property of NovaTrade and is protected by applicable intellectual property laws. You are granted a limited, non-exclusive, non-transferable license to use the Platform for personal trading purposes only.
        </Section>

        <Section title="9. Limitation of Liability">
          To the maximum extent permitted by applicable law, NovaTrade shall not be liable for any indirect, incidental, special, consequential, or punitive damages, including loss of profits or data, arising from your use of the Platform. Our total liability shall not exceed the amount deposited by you in the twelve (12) months preceding the claim.
        </Section>

        <Section title="10. Termination">
          NovaTrade reserves the right to suspend or terminate your account at any time, with or without notice, for violation of these Terms, regulatory requirements, or for any other reason at our discretion. Upon termination, any outstanding balances will be returned to you after applicable fees, subject to compliance requirements.
        </Section>

        <Section title="11. Governing Law">
          These Terms shall be governed by and construed in accordance with applicable international commercial laws. Any disputes shall be resolved through binding arbitration.
        </Section>

        <Section title="12. Contact">
          For questions regarding these Terms, contact our support team via WhatsApp: <a href="https://wa.me/96181059623" className="text-primary hover:underline">+961 81 059 623</a>.
        </Section>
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
