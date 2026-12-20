import { Area, AreaChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts';
import type { EquityPoint } from '../../shared/types.ts';
import { fmtShortTime, fmtUsd } from '../lib/format.ts';

interface EquitySparkChartProps {
  points: EquityPoint[];
  startingEquity: number;
  height?: number;
}

export function EquitySparkChart({
  points,
  startingEquity,
  height = 88,
}: EquitySparkChartProps) {
  const data = points.map((p) => ({
    time: fmtShortTime(p.time),
    equity: p.equity,
  }));
  const current = points[points.length - 1]?.equity ?? startingEquity;
  const up = current >= startingEquity;
  const stroke = up ? '#38bdf8' : '#ef4444';

  return (
    <div className="w-full" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 4, right: 2, left: 2, bottom: 0 }}>
          <defs>
            <linearGradient id="equitySpark" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={stroke} stopOpacity={0.32} />
              <stop offset="100%" stopColor={stroke} stopOpacity={0.01} />
            </linearGradient>
          </defs>
          <YAxis hide domain={['dataMin - 20', 'dataMax + 20']} />
          <Tooltip
            contentStyle={{
              backgroundColor: '#0b0f16',
              border: '1px solid #29364d',
              borderRadius: '6px',
              fontSize: '11px',
              fontFamily: 'JetBrains Mono',
            }}
            formatter={(val: unknown) => [fmtUsd(Number(val)), 'Equity']}
          />
          <Area
            type="monotone"
            dataKey="equity"
            stroke={stroke}
            strokeWidth={1.75}
            fill="url(#equitySpark)"
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
