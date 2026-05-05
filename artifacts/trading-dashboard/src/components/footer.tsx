import { Link } from "wouter";
import { TrendingUp, MessageCircle, Shield } from "lucide-react";

export function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className="shrink-0 border-t border-border bg-card text-muted-foreground">
      <div className="max-w-6xl mx-auto px-5 py-7">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-7 mb-6">
          {/* Brand */}
          <div>
            <div className="flex items-center gap-2 mb-2.5">
              <div className="h-6 w-6 rounded-md bg-primary flex items-center justify-center">
                <TrendingUp className="h-3.5 w-3.5 text-primary-foreground" />
              </div>
              <span className="font-bold text-sm text-foreground">
                Nova<span className="text-primary">Trade</span>
              </span>
            </div>
            <p className="text-[11px] leading-relaxed">
              Professional online trading in Forex, Commodities, and Indices. Up to 500:1 leverage.
            </p>
          </div>

          {/* Legal */}
          <div>
            <h4 className="text-[10px] font-bold uppercase tracking-widest text-foreground mb-2.5 flex items-center gap-1.5">
              <Shield className="h-3 w-3" />Legal
            </h4>
            <div className="space-y-1.5 text-[11px]">
              <Link href="/terms"        className="block hover:text-foreground transition-colors">Terms of Service</Link>
              <Link href="/privacy"      className="block hover:text-foreground transition-colors">Privacy Policy</Link>
              <Link href="/risk-warning" className="block hover:text-foreground transition-colors">Risk Warning</Link>
            </div>
          </div>

          {/* Support */}
          <div>
            <h4 className="text-[10px] font-bold uppercase tracking-widest text-foreground mb-2.5 flex items-center gap-1.5">
              <MessageCircle className="h-3 w-3" />Support
            </h4>
            <div className="space-y-1.5 text-[11px]">
              <a
                href="https://wa.me/96181059623"
                target="_blank"
                rel="noopener noreferrer"
                className="block hover:text-foreground transition-colors"
              >
                WhatsApp Live Support
              </a>
              <Link href="/kyc"     className="block hover:text-foreground transition-colors">KYC Verification</Link>
              <Link href="/cashier" className="block hover:text-foreground transition-colors">Deposit &amp; Withdraw</Link>
            </div>
          </div>
        </div>

        {/* Risk Warning Banner */}
        <div className="rounded-md bg-yellow-500/5 border border-yellow-500/20 px-3 py-2.5 mb-4">
          <p className="text-[10px] text-yellow-400/80 leading-relaxed">
            <strong className="text-yellow-400">⚠ Risk Warning:</strong>{" "}
            CFDs are complex instruments and come with a high risk of losing money rapidly due to leverage.
            {" "}<strong>74–89% of retail investor accounts lose money when trading CFDs.</strong>{" "}
            You should consider whether you understand how CFDs work and whether you can afford to
            take the high risk of losing your money. Past performance is not indicative of future results.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-1 text-[10px]">
          <span>© {year} NovaTrade. All rights reserved.</span>
          <span>Trading in financial instruments involves substantial risk of loss.</span>
        </div>
      </div>
    </footer>
  );
}
