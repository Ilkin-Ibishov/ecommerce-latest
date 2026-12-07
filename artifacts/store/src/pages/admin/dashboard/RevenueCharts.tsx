import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, PieChart, Pie, Cell, Legend,
  BarChart, Bar,
} from "recharts";
import { useI18n } from "@/lib/i18n/context";
import { ORDER_STATUS_KEYS } from "@/lib/order-status-keys";
import type { DateRange } from "@/lib/dashboard-date-range";
import { Skeleton, RevenueTooltip } from "@/components/admin/dashboard/DashboardWidgets";
import type {
  DailyRevenue,
  RevenueByCat,
  StatusBucket,
} from "@/components/admin/dashboard/dashboard-summary";

interface RevenueAndStatusProps {
  loading: boolean;
  dateRange: DateRange;
  dailyRevenue: DailyRevenue[];
  statusBreakdown: StatusBucket[];
}

export function RevenueAndStatusCharts({ loading, dateRange, dailyRevenue, statusBreakdown }: RevenueAndStatusProps) {
  const { t } = useI18n();
  const statusLabel = (s: string) => (ORDER_STATUS_KEYS[s] ? t(ORDER_STATUS_KEYS[s]) : s.replace(/_/g, " "));
  const tickInterval = Math.max(1, Math.floor((dailyRevenue.length - 1) / 5));
  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-6">
      <div className="bg-card border border-border rounded-xl p-5">
        <h2 className="font-semibold mb-4">{t("Admin.Dashboard.revenueChart")} — {t(dateRange.labelKey)}</h2>
        {loading ? <Skeleton className="h-52 w-full" /> : (
          <ResponsiveContainer width="100%" height={210}>
            <LineChart data={dailyRevenue} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="date" tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} interval={tickInterval} tickLine={false} axisLine={false} />
              <YAxis tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }} tickLine={false} axisLine={false} tickFormatter={(v) => `${v} ₼`} width={52} />
              <Tooltip content={<RevenueTooltip />} />
              <Line type="monotone" dataKey="revenue" stroke="hsl(47 100% 50%)" strokeWidth={2} dot={false} activeDot={{ r: 4, fill: "hsl(47 100% 50%)" }} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>

      <div className="bg-card border border-border rounded-xl p-5">
        <h2 className="font-semibold mb-4">{t("Admin.Dashboard.ordersByStatus")}</h2>
        {loading ? <Skeleton className="h-52 w-full" /> : statusBreakdown.length === 0 ? (
          <div className="h-52 flex items-center justify-center text-muted-foreground text-sm">{t("Admin.Dashboard.noOrdersYet")}</div>
        ) : (
          <ResponsiveContainer width="100%" height={210}>
            <PieChart>
              <Pie data={statusBreakdown} cx="50%" cy="45%" innerRadius={55} outerRadius={80} paddingAngle={2} dataKey="value">
                {statusBreakdown.map((entry, i) => <Cell key={i} fill={entry.color} />)}
              </Pie>
              <Tooltip formatter={(value: any, name: any) => [value, statusLabel(String(name))]} contentStyle={{ background: "hsl(var(--popover))", border: "1px solid hsl(var(--border))", borderRadius: "8px", fontSize: "12px" }} />
              <Legend formatter={(value) => <span className="text-xs text-muted-foreground capitalize">{statusLabel(String(value))}</span>} />
            </PieChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

export function RevenueByCategoryChart({ dateRange, revenueByCategory }: { dateRange: DateRange; revenueByCategory: RevenueByCat[] }) {
  const { t } = useI18n();
  return (
    <div className="bg-card border border-border rounded-xl p-5">
      <h2 className="font-semibold mb-4">{t("Admin.Dashboard.revenueByCategory")} — {t(dateRange.labelKey)}</h2>
      <ResponsiveContainer width="100%" height={Math.max(160, revenueByCategory.length * 38)}>
        <BarChart
          data={revenueByCategory}
          layout="vertical"
          margin={{ top: 0, right: 64, bottom: 0, left: 0 }}
        >
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" horizontal={false} />
          <XAxis
            type="number"
            tick={{ fontSize: 10, fill: "hsl(var(--muted-foreground))" }}
            tickFormatter={(v) => `${v} ₼`}
            tickLine={false}
            axisLine={false}
          />
          <YAxis
            type="category"
            dataKey="title"
            tick={{ fontSize: 11, fill: "hsl(var(--foreground))" }}
            tickLine={false}
            axisLine={false}
            width={130}
          />
          <Tooltip
            formatter={(v: any) => [`${Number(v).toFixed(2)} AZN`, t("Admin.Dashboard.revenue")]}
            contentStyle={{
              background: "hsl(var(--popover))",
              border: "1px solid hsl(var(--border))",
              borderRadius: "8px",
              fontSize: "12px",
            }}
          />
          <Bar
            dataKey="revenue"
            fill="hsl(47 100% 50%)"
            radius={[0, 4, 4, 0]}
            label={{
              position: "right",
              formatter: (v: number) => `${Number(v).toFixed(0)} ₼`,
              fontSize: 10,
              fill: "hsl(var(--muted-foreground))",
            }}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
