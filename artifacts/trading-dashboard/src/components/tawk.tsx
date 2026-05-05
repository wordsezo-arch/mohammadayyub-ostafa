import { useEffect } from "react";

// Replace this with your Tawk.to Property ID from https://dashboard.tawk.to
// Go to Administration → Chat Widget → Direct Chat Link to find your Property ID
const TAWK_PROPERTY_ID = "YOUR_TAWK_PROPERTY_ID";
const TAWK_WIDGET_ID   = "default";

declare global {
  interface Window {
    Tawk_API?: Record<string, unknown>;
    Tawk_LoadStart?: Date;
  }
}

export function TawkChat() {
  useEffect(() => {
    if (!TAWK_PROPERTY_ID || TAWK_PROPERTY_ID === "YOUR_TAWK_PROPERTY_ID") return;
    if (document.getElementById("tawk-script")) return;

    window.Tawk_API       = window.Tawk_API       || {};
    window.Tawk_LoadStart = window.Tawk_LoadStart || new Date();

    const s1 = document.createElement("script");
    const s0 = document.getElementsByTagName("script")[0];
    s1.id        = "tawk-script";
    s1.async     = true;
    s1.src       = `https://embed.tawk.to/${TAWK_PROPERTY_ID}/${TAWK_WIDGET_ID}`;
    s1.charset   = "UTF-8";
    s1.setAttribute("crossorigin", "*");
    s0?.parentNode?.insertBefore(s1, s0);

    return () => {
      const el = document.getElementById("tawk-script");
      el?.remove();
    };
  }, []);

  return null;
}
