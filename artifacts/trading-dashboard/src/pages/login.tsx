import { useState, useRef } from "react";
import {
  Activity, Eye, EyeOff, Mail, Lock,
  TrendingUp, Shield, Zap, ArrowLeft, Copy, Check, ExternalLink,
} from "lucide-react";

type Mode = "signin" | "signup" | "forgot";

export default function LoginPage() {
  const [mode, setMode]           = useState<Mode>("signin");
  const [email, setEmail]         = useState("");
  const [password, setPassword]   = useState("");
  const [showPass, setShowPass]   = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError]         = useState<string | null>(null);
  const [resetLink, setResetLink] = useState<string | null>(null);
  const [copied, setCopied]       = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);

  function switchMode(m: Mode) {
    setMode(m);
    setError(null);
    setPassword("");
    setShowPass(false);
    setResetLink(null);
    setCopied(false);
    setTimeout(() => emailRef.current?.focus(), 50);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setIsLoading(true);

    try {
      if (mode === "forgot") {
        const res  = await fetch("/api/auth/forgot-password", {
          method:      "POST",
          credentials: "include",
          headers:     { "Content-Type": "application/json" },
          body:        JSON.stringify({ email: email.trim() }),
        });
        const data = (await res.json()) as { success?: boolean; resetLink?: string | null; error?: string };
        if (!res.ok) {
          setError(data.error ?? "Something went wrong.");
          return;
        }
        setResetLink(data.resetLink ?? null);
        return;
      }

      const endpoint = mode === "signin" ? "/api/auth/login" : "/api/auth/signup";
      const res = await fetch(endpoint, {
        method:      "POST",
        credentials: "include",
        headers:     { "Content-Type": "application/json" },
        body:        JSON.stringify({ email: email.trim(), password }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Something went wrong. Please try again.");
        return;
      }

      // Reload so AuthGuard re-initialises with the new session cookie.
      // (useAuth is local state per component instance — reload is the
      //  reliable way to propagate the cookie to the top-level guard.)
      window.location.reload();
    } catch {
      setError("Network error. Please check your connection.");
    } finally {
      setIsLoading(false);
    }
  }

  async function copyLink() {
    if (!resetLink) return;
    await navigator.clipboard.writeText(resetLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }

  const tabLabel: Record<Mode, string> = {
    signin: "Sign In",
    signup: "Create Account",
    forgot: "Reset Password",
  };

  return (
    <div
      className="bg-background flex flex-col items-center justify-center px-4"
      style={{
        minHeight:     "100dvh",
        paddingTop:    "max(1.5rem, env(safe-area-inset-top))",
        paddingBottom: "max(1.5rem, env(safe-area-inset-bottom))",
      }}
    >
      <div className="w-full max-w-sm">

        {/* Logo */}
        <div className="flex items-center justify-center gap-3 mb-8">
          <div className="p-2.5 rounded-xl bg-primary/10 border border-primary/20">
            <Activity className="h-7 w-7 text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Nova<span className="text-primary">Trade</span></h1>
            <p className="text-xs text-muted-foreground">Professional Trading Platform</p>
          </div>
        </div>

        {/* Card */}
        <div className="rounded-2xl border border-border bg-card shadow-2xl overflow-hidden">

          {/* Tab header */}
          {mode !== "forgot" ? (
            <div className="flex border-b border-border">
              {(["signin", "signup"] as Mode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => switchMode(m)}
                  className={`flex-1 py-3.5 text-sm font-semibold transition-colors ${
                    mode === m
                      ? "bg-primary/10 text-primary border-b-2 border-primary"
                      : "text-muted-foreground hover:text-foreground hover:bg-muted/30"
                  }`}
                >
                  {tabLabel[m]}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-2 border-b border-border px-4 py-3.5">
              <button
                type="button"
                onClick={() => switchMode("signin")}
                className="text-muted-foreground hover:text-foreground transition-colors"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <span className="text-sm font-semibold">{tabLabel.forgot}</span>
            </div>
          )}

          <div className="p-6">

            {/* ── Forgot-password: success state ─────────────────────────── */}
            {mode === "forgot" && resetLink && (
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  A password reset link has been generated for{" "}
                  <span className="font-medium text-foreground">{email}</span>.
                </p>
                <div className="rounded-lg bg-muted/60 border border-border p-3 space-y-2">
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                    Your reset link
                  </p>
                  <p className="text-xs font-mono break-all text-foreground leading-relaxed">
                    {resetLink}
                  </p>
                  <div className="flex gap-2 pt-1">
                    <button
                      onClick={copyLink}
                      className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-md bg-primary/10 text-primary hover:bg-primary/20 transition-colors font-medium"
                    >
                      {copied
                        ? <><Check className="h-3 w-3" /> Copied</>
                        : <><Copy className="h-3 w-3" /> Copy link</>}
                    </button>
                    <a
                      href={resetLink}
                      className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-md bg-muted hover:bg-muted/80 text-foreground transition-colors font-medium"
                    >
                      <ExternalLink className="h-3 w-3" />
                      Open
                    </a>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2">
                  ⏱ This link expires in{" "}
                  <span className="font-semibold text-amber-400">1 hour</span> and can only be used once.
                </p>
                <button
                  type="button"
                  onClick={() => switchMode("signin")}
                  className="w-full text-xs text-primary hover:underline text-center"
                >
                  ← Back to Sign In
                </button>
              </div>
            )}

            {/* ── Forgot-password: email entry form ──────────────────────── */}
            {mode === "forgot" && !resetLink && (
              <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                <p className="text-xs text-muted-foreground">
                  Enter the email address linked to your account and we'll generate a password reset link.
                </p>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                    <input
                      ref={emailRef}
                      type="email"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(e) => { setEmail(e.target.value); setError(null); }}
                      placeholder="you@example.com"
                      className="w-full h-11 pl-9 pr-4 rounded-lg bg-muted/50 border border-border text-sm placeholder:text-muted-foreground/50 focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary transition-all"
                    />
                  </div>
                </div>

                {error && (
                  <div className="flex items-start gap-2 text-destructive text-sm bg-destructive/10 border border-destructive/20 rounded-lg px-3 py-2.5">
                    <span className="shrink-0 mt-0.5">⚠</span>
                    <span>{error}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isLoading || !email}
                  className="w-full h-11 rounded-lg bg-primary text-primary-foreground font-semibold text-sm transition-all hover:bg-primary/90 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {isLoading ? (
                    <>
                      <span className="h-4 w-4 border-2 border-primary-foreground/40 border-t-primary-foreground rounded-full animate-spin" />
                      Generating link…
                    </>
                  ) : "Send Reset Link"}
                </button>
              </form>
            )}

            {/* ── Sign In / Sign Up form ──────────────────────────────────── */}
            {(mode === "signin" || mode === "signup") && (
              <>
                {mode === "signup" && (
                  <p className="text-xs text-muted-foreground text-center mb-5 bg-muted/40 rounded-lg px-3 py-2">
                    New account starts with{" "}
                    <span className="text-foreground font-semibold">$0.00</span>{" "}
                    balance — your unique ID is generated automatically.
                  </p>
                )}

                <form onSubmit={handleSubmit} className="space-y-4" noValidate>

                  {/* Email */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                      Email Address
                    </label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                      <input
                        ref={emailRef}
                        type="email"
                        autoComplete="email"
                        required
                        value={email}
                        onChange={(e) => { setEmail(e.target.value); setError(null); }}
                        placeholder="you@example.com"
                        className="w-full h-11 pl-9 pr-4 rounded-lg bg-muted/50 border border-border text-sm placeholder:text-muted-foreground/50 focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary transition-all"
                      />
                    </div>
                  </div>

                  {/* Password */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                      Password
                      {mode === "signup" && (
                        <span className="ml-1 normal-case font-normal">(min 8 chars)</span>
                      )}
                    </label>
                    <div className="relative">
                      <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                      <input
                        type={showPass ? "text" : "password"}
                        autoComplete={mode === "signin" ? "current-password" : "new-password"}
                        required
                        value={password}
                        onChange={(e) => { setPassword(e.target.value); setError(null); }}
                        placeholder="••••••••"
                        className="w-full h-11 pl-9 pr-11 rounded-lg bg-muted/50 border border-border text-sm placeholder:text-muted-foreground/50 focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary transition-all"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass((v) => !v)}
                        tabIndex={-1}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                      >
                        {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>

                    {/* Forgot password — sign-in only */}
                    {mode === "signin" && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => switchMode("forgot")}
                          className="text-xs text-muted-foreground hover:text-primary transition-colors"
                        >
                          Forgot password?
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Error */}
                  {error && (
                    <div className="flex items-start gap-2 text-destructive text-sm bg-destructive/10 border border-destructive/20 rounded-lg px-3 py-2.5">
                      <span className="shrink-0 mt-0.5">⚠</span>
                      <span>{error}</span>
                    </div>
                  )}

                  {/* Submit */}
                  <button
                    type="submit"
                    disabled={isLoading || !email || !password}
                    className="w-full h-11 rounded-lg bg-primary text-primary-foreground font-semibold text-sm transition-all hover:bg-primary/90 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                  >
                    {isLoading ? (
                      <>
                        <span className="h-4 w-4 border-2 border-primary-foreground/40 border-t-primary-foreground rounded-full animate-spin" />
                        {mode === "signin" ? "Signing in…" : "Creating account…"}
                      </>
                    ) : (
                      mode === "signin" ? "Sign In" : "Create Account"
                    )}
                  </button>
                </form>

                {/* Support notice */}
                <p className="mt-4 text-center text-xs text-muted-foreground">
                  If you encounter any problems,{" "}
                  <a
                    href="https://wa.me/96181059623"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-green-400 hover:underline font-medium"
                  >
                    contact the support team
                  </a>{" "}
                  immediately.
                </p>

                {/* Switch mode */}
                <p className="mt-2 text-center text-xs text-muted-foreground">
                  {mode === "signin" ? (
                    <>New here?{" "}
                      <button
                        type="button"
                        onClick={() => switchMode("signup")}
                        className="text-primary hover:underline font-medium"
                      >
                        Create a free account
                      </button>
                    </>
                  ) : (
                    <>Already have an account?{" "}
                      <button
                        type="button"
                        onClick={() => switchMode("signin")}
                        className="text-primary hover:underline font-medium"
                      >
                        Sign in
                      </button>
                    </>
                  )}
                </p>
              </>
            )}
          </div>
        </div>

        {/* Feature highlights */}
        <div className="mt-6 space-y-2">
          {[
            { icon: TrendingUp, text: "Live charts · Real-time WebSocket prices" },
            { icon: Zap,        text: "Instant order execution with SL/TP" },
            { icon: Shield,     text: "Secure sessions · Your data is private" },
          ].map(({ icon: Icon, text }) => (
            <div key={text} className="flex items-center gap-2.5 text-xs text-muted-foreground">
              <Icon className="h-3.5 w-3.5 shrink-0 text-primary/60" />
              <span>{text}</span>
            </div>
          ))}
        </div>

        {/* Live ticker */}
        <div className="mt-5 flex items-center justify-center gap-5 text-xs text-muted-foreground">
          {["XAUUSD", "EURUSD", "BTCUSD"].map((sym) => (
            <span key={sym} className="font-mono">
              {sym} <span className="text-green-500">●</span> LIVE
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
