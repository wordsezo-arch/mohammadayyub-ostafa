import { useGetTradeSummary, getGetTradeSummaryQueryKey } from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, Legend } from "recharts";
import { TrendingUp, TrendingDown, Target, Activity, DollarSign, ArrowUpRight, ArrowDownRight } from "lucide-react";

export default function Summary() {
  const { data: summary, isLoading } = useGetTradeSummary({
    query: { queryKey: getGetTradeSummaryQueryKey() }
  });

  if (isLoading || !summary) {
    return (
      <div className="p-4 md:p-6 lg:p-8 max-w-7xl mx-auto w-full space-y-6">
        <Skeleton className="h-10 w-48 mb-6" />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-32 w-full rounded-xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Skeleton className="h-80 w-full rounded-xl" />
          <Skeleton className="h-80 w-full rounded-xl" />
        </div>
      </div>
    );
  }

  const pieData = [
    { name: "Winning Trades", value: summary.winningTrades, color: "hsl(var(--success))" },
    { name: "Losing Trades", value: summary.losingTrades, color: "hsl(var(--destructive))" }
  ];

  return (
    <div className="p-4 md:p-6 lg:p-8 max-w-7xl mx-auto w-full">
      <div className="mb-6">
        <h1 className="text-2xl font-bold">Performance Summary</h1>
        <p className="text-muted-foreground">Analytics and statistics across all your trades</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <Card className="bg-card/50 backdrop-blur">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Total P&L</CardTitle>
            <DollarSign className={`h-4 w-4 ${summary.totalPnl >= 0 ? "text-success" : "text-destructive"}`} />
          </CardHeader>
          <CardContent>
            <div className={`text-3xl font-bold font-mono ${summary.totalPnl >= 0 ? "text-success" : "text-destructive"}`}>
              {summary.totalPnl > 0 ? "+" : summary.totalPnl < 0 ? "-" : ""}${Math.abs(summary.totalPnl).toFixed(2)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">Net profit/loss</p>
          </CardContent>
        </Card>

        <Card className="bg-card/50 backdrop-blur">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Win Rate</CardTitle>
            <Target className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold font-mono">{summary.winRate.toFixed(1)}%</div>
            <p className="text-xs text-muted-foreground mt-1">{summary.winningTrades} out of {summary.totalTrades} trades</p>
          </CardContent>
        </Card>

        <Card className="bg-card/50 backdrop-blur">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Best Trade</CardTitle>
            <TrendingUp className="h-4 w-4 text-success" />
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold font-mono text-success">+${summary.bestTrade.toFixed(2)}</div>
            <p className="text-xs text-muted-foreground mt-1">Highest profit single trade</p>
          </CardContent>
        </Card>

        <Card className="bg-card/50 backdrop-blur">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground uppercase tracking-wider">Worst Trade</CardTitle>
            <TrendingDown className="h-4 w-4 text-destructive" />
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold font-mono text-destructive">-${Math.abs(summary.worstTrade).toFixed(2)}</div>
            <p className="text-xs text-muted-foreground mt-1">Largest loss single trade</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>Win / Loss Distribution</CardTitle>
          </CardHeader>
          <CardContent className="h-72">
            {summary.totalTrades > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pieData}
                    cx="50%"
                    cy="50%"
                    innerRadius={60}
                    outerRadius={90}
                    paddingAngle={5}
                    dataKey="value"
                    stroke="none"
                  >
                    {pieData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip 
                    contentStyle={{ backgroundColor: "hsl(var(--card))", borderColor: "hsl(var(--border))", borderRadius: "0.5rem" }}
                    itemStyle={{ color: "hsl(var(--foreground))" }}
                  />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-muted-foreground">
                No trades data available
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Trade Averages</CardTitle>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex items-center justify-between p-4 bg-muted/30 rounded-lg">
              <div className="flex items-center gap-3">
                <Activity className="h-5 w-5 text-primary" />
                <div>
                  <div className="font-semibold">Average P&L per Trade</div>
                  <div className="text-sm text-muted-foreground">Mean return across all closed positions</div>
                </div>
              </div>
              <div className={`text-xl font-bold font-mono ${summary.averagePnl >= 0 ? "text-success" : "text-destructive"}`}>
                {summary.averagePnl > 0 ? "+" : summary.averagePnl < 0 ? "-" : ""}${Math.abs(summary.averagePnl).toFixed(2)}
              </div>
            </div>

            <div className="flex items-center justify-between p-4 bg-muted/30 rounded-lg">
              <div className="flex items-center gap-3">
                <ArrowUpRight className="h-5 w-5 text-success" />
                <div>
                  <div className="font-semibold">Total Trades Taken</div>
                  <div className="text-sm text-muted-foreground">Overall activity volume</div>
                </div>
              </div>
              <div className="text-xl font-bold font-mono">
                {summary.totalTrades}
              </div>
            </div>

            <div className="flex items-center justify-between p-4 bg-muted/30 rounded-lg">
              <div className="flex items-center gap-3">
                <ArrowDownRight className="h-5 w-5 text-destructive" />
                <div>
                  <div className="font-semibold">Losing Trades</div>
                  <div className="text-sm text-muted-foreground">Number of unsuccessful positions</div>
                </div>
              </div>
              <div className="text-xl font-bold font-mono">
                {summary.losingTrades}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}