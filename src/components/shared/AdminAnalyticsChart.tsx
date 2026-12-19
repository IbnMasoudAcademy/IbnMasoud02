import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

export interface ClassAnalyticsRow {
  name: string;
  attendance: number;
  mastery: number;
  students: number;
}

export function AdminAnalyticsChart({ data }: { data: ClassAnalyticsRow[] }) {
  return (
    <div className="h-64 w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 16, left: -15, bottom: 5 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
          <XAxis dataKey="name" tick={{ fontSize: 11, fill: 'var(--mut)' }} />
          <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: 'var(--mut)' }} />
          <Tooltip
            contentStyle={{
              backgroundColor: 'var(--card)',
              borderColor: 'var(--line)',
              borderRadius: 12,
              fontSize: 12,
              direction: 'rtl',
            }}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Bar dataKey="attendance" name="الحضور %" fill="#0F5132" radius={[8, 8, 0, 0]} />
          <Bar dataKey="mastery" name="الإتقان %" fill="#C89B3C" radius={[8, 8, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export default AdminAnalyticsChart;
