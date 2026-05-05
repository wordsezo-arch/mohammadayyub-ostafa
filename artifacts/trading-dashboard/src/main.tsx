import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

// ── Remove splash & cancel timeout as soon as React renders ──────────────────
function removeSplash() {
  // Cancel the HTML-inline timeout safety-net
  if (typeof window.__splashTimeout !== "undefined") {
    clearTimeout(window.__splashTimeout as ReturnType<typeof setTimeout>);
  }
  const splash = document.getElementById("splash");
  if (splash) {
    splash.style.opacity = "0";
    setTimeout(() => splash.remove(), 280);
  }
}

// Declare the global so TypeScript is happy
declare global {
  interface Window { __splashTimeout?: ReturnType<typeof setTimeout>; }
}

createRoot(document.getElementById("root")!).render(<App />);

// ── PWA Service Worker registration (production only) ────────────────────────
// The dev preview URL (.replit.dev) is auth-gated — registering a SW there
// caches a shell whose JS modules then fail to load.  Only activate the SW on
// the published domain (.replit.app) or any custom domain.
const isDevPreview = window.location.hostname.endsWith(".replit.dev");

if ("serviceWorker" in navigator && !isDevPreview) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((reg) => { reg.update().catch(() => {}); })
      .catch(() => {});
  });
}

// On the dev preview URL, unregister any existing SW so it can't serve
// a stale cached shell that blocks future loads.
if ("serviceWorker" in navigator && isDevPreview) {
  navigator.serviceWorker.getRegistrations().then((regs) => {
    regs.forEach((r) => r.unregister());
  });
}

export { removeSplash };
