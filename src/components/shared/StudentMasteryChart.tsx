import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

export interface MasteryPoint {
  lessonNo: number;
  label: string;
  pct: number;
}

interface Props {
  data: MasteryPoint[];
  goalPct: number;
}

export function StudentMasteryChart({ data, goalPct }: Props) {
  return (
    <div className="h-48 w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
          <defs>
            <linearGradient id="masteryFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="#0F5132" stopOpacity={0.35} />
              <stop offset="95%" stopColor="#0F5132" stopOpacity={0.03} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" />
          <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--mut)' }} />
          <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: 'var(--mut)' }} />
          <Tooltip
            contentStyle={{
              backgroundColor: 'var(--card)',
              borderColor: 'var(--line)',
              borderRadius: 12,
              fontSize: 12,
              direction: 'rtl',
            }}
            formatter={(value: unknown) => [`${value}%`, 'الإتقان']}
          />
          <ReferenceLine
            y={goalPct}
            stroke="#C89B3C"
            strokeDasharray="5 5"
            label={{ value: `الهدف ${goalPct}%`, position: 'insideTopRight', fill: '#C89B3C', fontSize: 10 }}
          />
          <Area
            type="monotone"
            dataKey="pct"
            stroke="#0F5132"
            strokeWidth={2.5}
            fill="url(#masteryFill)"
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export default StudentMasteryChart;
