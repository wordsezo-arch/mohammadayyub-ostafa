import { useGetTradeHistory, getGetTradeHistoryQueryKey } from "@workspace/api-client-react";
import { format } from "date-fns";

export default function History() {
  const { data: trades, isLoading } = useGetTradeHistory({}, {
    query: { queryKey: getGetTradeHistoryQueryKey() }
  });

  return (
    <div className="p-4 md:p-6 lg:p-8 max-w-7xl mx-auto w-full">
      <div className="mb-6">
        <h1 className="text-2xl font-bold">Trade History</h1>
        <p className="text-muted-foreground">View your closed positions and performance</p>
      </div>

      <div className="bg-card border border-border rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-muted-foreground bg-muted/50 border-b border-border">
              <tr>
                <th className="px-4 py-3 font-medium">Time Opened</th>
                <th className="px-4 py-3 font-medium">Time Closed</th>
                <th className="px-4 py-3 font-medium">Symbol</th>
                <th className="px-4 py-3 font-medium">Type</th>
                <th className="px-4 py-3 font-medium">Lots</th>
                <th className="px-4 py-3 font-medium">Open Price</th>
                <th className="px-4 py-3 font-medium">Close Price</th>
                <th className="px-4 py-3 font-medium text-right">Commission</th>
                <th className="px-4 py-3 font-medium text-right">P&L</th>
                <th className="px-4 py-3 font-medium text-right">Net P&L</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {isLoading ? (
                <tr>
                  <td colSpan={10} className="p-8 text-center text-muted-foreground">Loading history...</td>
                </tr>
              ) : trades?.length === 0 ? (
                <tr>
                  <td colSpan={10} className="p-12 text-center text-muted-foreground">
                    <div className="text-lg font-medium mb-1">No trade history</div>
                    <p className="text-sm">You haven't closed any positions yet.</p>
                  </td>
                </tr>
              ) : (
                trades?.map(trade => {
                  const commission = trade.commission ?? 0;
                  const netPnl = +(trade.pnl - commission).toFixed(2);
                  return (
                    <tr key={trade.id} className="hover:bg-muted/50 transition-colors">
                      <td className="px-4 py-3 font-mono text-muted-foreground">
                        {format(new Date(trade.openedAt), "MMM d, HH:mm:ss")}
                      </td>
                      <td className="px-4 py-3 font-mono text-muted-foreground">
                        {trade.closedAt ? format(new Date(trade.closedAt), "MMM d, HH:mm:ss") : "-"}
                      </td>
                      <td className="px-4 py-3 font-bold">{trade.symbol}</td>
                      <td className="px-4 py-3">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                          trade.type === "buy" ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive"
                        }`}>
                          {trade.type}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono">{trade.lots.toFixed(2)}</td>
                      <td className="px-4 py-3 font-mono">{trade.openPrice.toFixed(2)}</td>
                      <td className="px-4 py-3 font-mono">{trade.closePrice?.toFixed(2) || "-"}</td>
                      <td className="px-4 py-3 font-mono text-right text-destructive">
                        -${commission.toFixed(2)}
                      </td>
                      <td className={`px-4 py-3 font-mono text-right ${
                        trade.pnl > 0 ? "text-success" : trade.pnl < 0 ? "text-destructive" : "text-muted-foreground"
                      }`}>
                        {trade.pnl > 0 ? "+" : trade.pnl < 0 ? "-" : ""}${Math.abs(trade.pnl).toFixed(2)}
                      </td>
                      <td className={`px-4 py-3 font-mono font-bold text-right ${
                        netPnl > 0 ? "text-success" : netPnl < 0 ? "text-destructive" : "text-muted-foreground"
                      }`}>
                        {netPnl > 0 ? "+" : netPnl < 0 ? "-" : ""}${Math.abs(netPnl).toFixed(2)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Legend */}
        {trades && trades.length > 0 && (
          <div className="px-4 py-3 border-t border-border bg-muted/30 flex items-center gap-6 text-xs text-muted-foreground">
            <span>Commission: <span className="text-destructive font-mono">$1.00</span> fixed per trade</span>
            <span>Net P&L = Gross P&L − Commission</span>
          </div>
        )}
      </div>
    </div>
  );
}
