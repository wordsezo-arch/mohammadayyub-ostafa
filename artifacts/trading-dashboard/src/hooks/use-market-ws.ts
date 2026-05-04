import { useEffect, useRef, useState, useCallback } from "react";

export interface WsSymbolPrice {
  symbol: string;
  name: string;
  bid: number;
  ask: number;
  spread: number;
  change: number;
  changePct: number;
  prev: number;        // previous tick bid — compare with bid for direction
  trending: "up" | "down" | "flat";
  high: number;
  low: number;
  timestamp: string;
}

interface UseMarketWsReturn {
  prices: Record<string, WsSymbolPrice>;  // keyed by symbol
  watchlist: WsSymbolPrice[];
  connected: boolean;
}

const WS_URL = (() => {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/ws`;
})();

export function useMarketWs(): UseMarketWsReturn {
  const [prices, setPrices] = useState<Record<string, WsSymbolPrice>>({});
  const [connected, setConnected] = useState(false);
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
      // Reconnect after 2 s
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

  return { prices, watchlist, connected };
}
