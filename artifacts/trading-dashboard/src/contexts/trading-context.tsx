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
  const [prices, setPrices] = useState<Record<string, WsSymbolPrice>>({});
  const [connected, setConnected] = useState(false);
  const [activeSymbol, setActiveSymbol] = useState("XAUUSD");

  const wsRef = useRef<WebSocket | null>(null);
  const retryRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const connect = useCallback(() => {
    if (wsRef.current && wsRef.current.readyState <= WebSocket.OPEN) return;

    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;

    ws.onopen = () => setConnected(true);

    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data as string);
        if (msg.type === "prices" && Array.isArray(msg.data)) {
          setPrices((prev) => {
            const next = { ...prev };
            for (const item of msg.data as WsSymbolPrice[]) {
              next[item.symbol] = item;
            }
            return next;
          });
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
