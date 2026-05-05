import { Link } from "wouter";
import { ArrowLeft, TrendingUp } from "lucide-react";

export default function PrivacyPolicy() {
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
          <h1 className="text-3xl font-bold mb-2">Privacy Policy</h1>
          <p className="text-muted-foreground text-sm">Last updated: {new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })}</p>
        </div>

        <Section title="1. Introduction">
          NovaTrade ("we", "us", or "our") is committed to protecting your personal data. This Privacy Policy explains how we collect, use, disclose, and safeguard your information when you use our trading platform. By using our Service, you consent to the practices described in this Policy.
        </Section>

        <Section title="2. Information We Collect">
          We collect the following categories of personal data:
        </Section>
        <ul className="text-sm text-muted-foreground leading-relaxed space-y-1.5 pl-5 list-disc">
          <li><strong className="text-foreground">Identity Data:</strong> Full name, date of birth, nationality (collected during KYC verification)</li>
          <li><strong className="text-foreground">Contact Data:</strong> Email address, phone number</li>
          <li><strong className="text-foreground">Financial Data:</strong> Deposit/withdrawal records, trading history, wallet addresses</li>
          <li><strong className="text-foreground">Document Data:</strong> Government-issued ID images, selfie photos (KYC only — stored securely)</li>
          <li><strong className="text-foreground">Technical Data:</strong> IP address, browser type, device information, login timestamps</li>
          <li><strong className="text-foreground">Usage Data:</strong> Platform interaction logs, trading patterns</li>
        </ul>

        <Section title="3. How We Use Your Information">
          We use your personal data for the following purposes:
        </Section>
        <ul className="text-sm text-muted-foreground leading-relaxed space-y-1.5 pl-5 list-disc">
          <li>To create and manage your trading account</li>
          <li>To verify your identity and comply with Anti-Money Laundering (AML) regulations</li>
          <li>To process deposits, withdrawals, and trades</li>
          <li>To send account notifications, security alerts, and transaction confirmations</li>
          <li>To detect and prevent fraud, abuse, and unauthorized access</li>
          <li>To comply with legal obligations and regulatory requirements</li>
          <li>To improve our platform and user experience</li>
        </ul>

        <Section title="4. Legal Basis for Processing">
          We process your personal data under the following legal bases: (a) <strong>Contractual Necessity</strong> — to perform our obligations under the Terms of Service; (b) <strong>Legal Obligation</strong> — to comply with AML, KYC, and financial regulations; (c) <strong>Legitimate Interests</strong> — to prevent fraud and ensure platform security; (d) <strong>Consent</strong> — for marketing communications (you may withdraw consent at any time).
        </Section>

        <Section title="5. Data Retention">
          We retain your personal data for as long as your account is active and for a minimum of 5 years after account closure to comply with financial regulations. KYC documents are retained for the period required by applicable law. You may request deletion of data not subject to legal retention requirements.
        </Section>

        <Section title="6. Data Security">
          We implement industry-standard security measures including: encrypted data transmission (TLS/SSL), hashed passwords with salting, access controls limiting data to authorized personnel, regular security audits, and database encryption at rest. Despite these measures, no system is 100% secure and we cannot guarantee absolute security.
        </Section>

        <Section title="7. Data Sharing">
          We do not sell your personal data. We may share data with: (a) payment processors required to process your transactions; (b) regulatory authorities upon lawful request; (c) fraud prevention services; (d) service providers bound by confidentiality agreements. All third parties are required to handle your data securely and in accordance with applicable laws.
        </Section>

        <Section title="8. Your Rights">
          Subject to applicable law, you have the right to: access your personal data, correct inaccurate data, request erasure of data (where legally permissible), object to processing, request data portability, and withdraw consent. To exercise these rights, contact us via WhatsApp: <a href="https://wa.me/96181059623" className="text-primary hover:underline">+961 81 059 623</a>.
        </Section>

        <Section title="9. Cookies">
          We use session cookies strictly necessary for authentication and platform functionality. We do not use tracking or advertising cookies. You can disable cookies in your browser settings, but this may affect platform functionality.
        </Section>

        <Section title="10. Changes to This Policy">
          We may update this Privacy Policy periodically. We will notify you of significant changes via email or a prominent notice on the Platform. Continued use after changes constitutes acceptance of the revised Policy.
        </Section>

        <Section title="11. Contact Us">
          For privacy-related inquiries, contact: <a href="https://wa.me/96181059623" className="text-primary hover:underline">+961 81 059 623</a> (WhatsApp).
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
