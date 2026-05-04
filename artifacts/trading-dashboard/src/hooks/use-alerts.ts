import { useState, useEffect, useRef, useCallback } from "react";

export interface PriceAlert {
  id: string;
  symbol: string;
  price: number;
  direction: "above" | "below";
  label?: string;
  triggered: boolean;
  createdAt: number;
}

const STORAGE_KEY = "trade_pro_alerts";

function load(): PriceAlert[] {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
  } catch {
    return [];
  }
}

function save(alerts: PriceAlert[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(alerts));
}

export function useAlerts(
  prices: Record<string, { bid: number }>,
  onTrigger: (alert: PriceAlert) => void,
) {
  const [alerts, setAlerts] = useState<PriceAlert[]>(load);
  const alertsRef = useRef(alerts);
  const onTriggerRef = useRef(onTrigger);

  useEffect(() => { alertsRef.current = alerts; }, [alerts]);
  useEffect(() => { onTriggerRef.current = onTrigger; }, [onTrigger]);

  // Persist to localStorage whenever alerts change
  useEffect(() => { save(alerts); }, [alerts]);

  // Check prices on every WS tick
  useEffect(() => {
    const triggered: string[] = [];

    for (const alert of alertsRef.current) {
      if (alert.triggered) continue;
      const lp = prices[alert.symbol];
      if (!lp) continue;

      const crossed =
        (alert.direction === "above" && lp.bid >= alert.price) ||
        (alert.direction === "below" && lp.bid <= alert.price);

      if (crossed) {
        triggered.push(alert.id);
        onTriggerRef.current(alert);
      }
    }

    if (triggered.length > 0) {
      setAlerts((prev) => {
        const next = prev.map((a) =>
          triggered.includes(a.id) ? { ...a, triggered: true } : a
        );
        save(next);
        return next;
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prices]);

  const addAlert = useCallback(
    (symbol: string, price: number, direction: "above" | "below", label?: string) => {
      const alert: PriceAlert = {
        id: crypto.randomUUID(),
        symbol,
        price,
        direction,
        label,
        triggered: false,
        createdAt: Date.now(),
      };
      setAlerts((prev) => {
        const next = [...prev, alert];
        save(next);
        return next;
      });
    },
    [],
  );

  const removeAlert = useCallback((id: string) => {
    setAlerts((prev) => {
      const next = prev.filter((a) => a.id !== id);
      save(next);
      return next;
    });
  }, []);

  const clearTriggered = useCallback(() => {
    setAlerts((prev) => {
      const next = prev.filter((a) => !a.triggered);
      save(next);
      return next;
    });
  }, []);

  return { alerts, addAlert, removeAlert, clearTriggered };
}
