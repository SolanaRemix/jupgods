import { useMemo } from 'react';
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
import type { MarketSnapshot, Position } from '../../shared/types.ts';
import { fmtPrice, fmtShortTime } from '../lib/format.ts';

interface MarketChartProps {
  market: MarketSnapshot | undefined;
  positions: Position[];
  height?: number;
}

export function MarketChart({ market, positions, height = 260 }: MarketChartProps) {
  const data = useMemo(() => {
    if (!market) return [];
    return market.candles.map((c) => ({
      time: fmtShortTime(c.time),
      price: c.close,
      high: c.high,
      low: c.low,
      volume: c.volume,
    }));
  }, [market]);

  const activePositions = useMemo(
    () => positions.filter((p) => p.status === 'OPEN' && p.symbol === market?.symbol),
    [positions, market?.symbol],
  );

  const isPositive = (market?.change24hPct ?? 0) >= 0;
  const strokeColor = isPositive ? '#22c55e' : '#ef4444';
  const gradId = `mktGrad-${market?.symbol ?? 'default'}`;

  const domain = useMemo<[number, number]>(() => {
    if (data.length === 0) return [0, 100];
    let min = Math.min(...data.map((d) => d.low));
    let max = Math.max(...data.map((d) => d.high));
    for (const p of activePositions) {
      min = Math.min(min, p.entryPrice);
      max = Math.max(max, p.entryPrice);
      if (p.stopLossPrice) min = Math.min(min, p.stopLossPrice);
      if (p.takeProfitPrice) max = Math.max(max, p.takeProfitPrice);
    }
    const pad = Math.max(0.001, (max - min) * 0.14);
    return [min - pad, max + pad];
  }, [data, activePositions]);

  if (!market || data.length === 0) {
    return (
      <div
        className="flex items-center justify-center text-xs text-slate-500 font-mono"
        style={{ height }}
      >
        Waiting for live {market?.symbol ?? 'market'} candles…
      </div>
    );
  }

  return (
    <div className="w-full" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={strokeColor} stopOpacity={0.28} />
              <stop offset="100%" stopColor={strokeColor} stopOpacity={0.01} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="2 4" stroke="rgba(51,65,85,0.28)" vertical={false} />
          <XAxis
            dataKey="time"
            tick={{ fill: '#64748b', fontSize: 10, fontFamily: 'JetBrains Mono' }}
            tickLine={false}
            axisLine={false}
            minTickGap={34}
          />
          <YAxis
            domain={domain}
            orientation="right"
            tick={{ fill: '#94a3b8', fontSize: 10, fontFamily: 'JetBrains Mono' }}
            tickLine={false}
            axisLine={false}
            width={68}
            tickFormatter={(v: number) =>
              v >= 1000 ? `$${v.toFixed(0)}` : `$${v.toFixed(v >= 10 ? 2 : 3)}`
            }
          />
          <Tooltip
            contentStyle={{
              backgroundColor: '#0b0f16',
              border: '1px solid #29364d',
              borderRadius: '6px',
              fontFamily: 'JetBrains Mono',
              fontSize: '11px',
              color: '#e2e8f0',
            }}
            formatter={(val: unknown) => [fmtPrice(Number(val)), market.symbol]}
          />
          {activePositions.map((pos) => (
            <ReferenceLine
              key={`entry-${pos.id}`}
              y={pos.entryPrice}
              stroke="#38bdf8"
              strokeDasharray="4 3"
              label={{
                value: `${pos.side} ${fmtPrice(pos.entryPrice)}`,
                position: 'insideTopLeft',
                fill: '#38bdf8',
                fontSize: 10,
                fontFamily: 'JetBrains Mono',
              }}
            />
          ))}
          {activePositions.map(
            (pos) =>
              pos.takeProfitPrice && (
                <ReferenceLine
                  key={`tp-${pos.id}`}
                  y={pos.takeProfitPrice}
                  stroke="#22c55e"
                  strokeDasharray="2 3"
                />
              ),
          )}
          {activePositions.map(
            (pos) =>
              pos.stopLossPrice && (
                <ReferenceLine
                  key={`sl-${pos.id}`}
                  y={pos.stopLossPrice}
                  stroke="#ef4444"
                  strokeDasharray="2 3"
                />
              ),
          )}
          <Area
            type="monotone"
            dataKey="price"
            stroke={strokeColor}
            strokeWidth={1.75}
            fill={`url(#${gradId})`}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
