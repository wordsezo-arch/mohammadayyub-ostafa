import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

// ── Remove splash as soon as React renders ────────────────────────────────────
export function removeSplash() {
  const splash = document.getElementById("splash");
  if (splash) {
    splash.style.opacity = "0";
    splash.style.transition = "opacity 0.25s ease";
    setTimeout(() => splash.remove(), 280);
  }
}

createRoot(document.getElementById("root")!).render(<App />);

// ── PWA Service Worker (production only) ──────────────────────────────────────
// The dev preview URL (.replit.dev) is auth-gated — skip SW there entirely.
const isDevPreview = window.location.hostname.endsWith(".replit.dev");

if ("serviceWorker" in navigator && !isDevPreview) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((reg) => { reg.update().catch(() => {}); })
      .catch(() => {});
  });
}

if ("serviceWorker" in navigator && isDevPreview) {
  navigator.serviceWorker.getRegistrations().then((regs) => {
    regs.forEach((r) => r.unregister());
  });
}
