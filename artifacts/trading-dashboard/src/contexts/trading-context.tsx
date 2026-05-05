import {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useCallback,
  type ReactNode,
} from "react";

export interface WsSymbolPrice {
  symbol: string;
  name: string;
  bid: number;
  ask: number;
  spread: number;
  change: number;
  changePct: number;
  prev: number;
  trending: "up" | "down" | "flat";
  high: number;
  low: number;
  timestamp: string;
}

interface TradingContextValue {
  prices: Record<string, WsSymbolPrice>;
  watchlist: WsSymbolPrice[];
  connected: boolean;
  activeSymbol: string;
  setActiveSymbol: (s: string) => void;
}

const TradingContext = createContext<TradingContextValue | null>(null);

const WS_URL = (() => {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/ws`;
})();

export function TradingProvider({ children }: { children: ReactNode }) {
  // ── Ref-based price store: WS messages write here synchronously (zero
  // React overhead).  A requestAnimationFrame loop flushes to React state
  // at the display refresh rate (~60 fps on desktop, ~60 fps on iPhone 8+).
  // This eliminates the React batching delay and keeps the UI buttery even
  // on lower-end devices.
  const pricesRef  = useRef<Record<string, WsSymbolPrice>>({});
  const dirtyRef   = useRef(false);
  const rafRef     = useRef<number>(0);

  const [prices,    setPrices]    = useState<Record<string, WsSymbolPrice>>({});
  const [connected, setConnected] = useState(false);
  const [activeSymbol, setActiveSymbol] = useState("XAUUSD");

  const wsRef    = useRef<WebSocket | null>(null);
  const retryRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── RAF loop: runs every frame, flushes prices ref → React state only when
  // new data has arrived.  Caps re-renders at the screen refresh rate.
  useEffect(() => {
    const loop = () => {
      if (dirtyRef.current) {
        dirtyRef.current = false;
        // Shallow-copy so React detects the new reference
        setPrices({ ...pricesRef.current });
      }
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafRef.current);
  }, []);

  const connect = useCallback(() => {
    if (wsRef.current && wsRef.current.readyState <= WebSocket.OPEN) return;

    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;

    ws.onopen = () => setConnected(true);

    ws.onmessage = (evt) => {
      // ── Hot path: parse and write to ref synchronously — NO setState here.
      // The RAF loop above picks this up within one frame (~16 ms).
      try {
        const msg = JSON.parse(evt.data as string) as { type: string; data: WsSymbolPrice[] };
        if (msg.type === "prices" && Array.isArray(msg.data)) {
          for (const item of msg.data) {
            pricesRef.current[item.symbol] = item;
          }
          dirtyRef.current = true;
        }
      } catch {
        // ignore malformed frames
      }
    };

    ws.onclose = () => {
      setConnected(false);
      retryRef.current = setTimeout(connect, 2000);
    };

    ws.onerror = () => ws.close();
  }, []);

  useEffect(() => {
    connect();
    return () => {
      if (retryRef.current) clearTimeout(retryRef.current);
      wsRef.current?.close();
    };
  }, [connect]);

  const watchlist = Object.values(prices);

  return (
    <TradingContext.Provider
      value={{ prices, watchlist, connected, activeSymbol, setActiveSymbol }}
    >
      {children}
    </TradingContext.Provider>
  );
}

export function useTradingContext(): TradingContextValue {
  const ctx = useContext(TradingContext);
  if (!ctx) throw new Error("useTradingContext must be used inside TradingProvider");
  return ctx;
}
