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

// ── PWA Service Worker registration ──────────────────────────────────────────
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((reg) => { reg.update().catch(() => {}); })
      .catch(() => {});
  });
}

export { removeSplash };
