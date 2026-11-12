'use client';
import { useEffect, useRef, useState } from 'react';
import { weekdayOf } from '@/lib/format';

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(700);
  useEffect(() => {
    if (!ref.current) return;
    const o = new ResizeObserver(([e]) => e && setWidth(Math.max(280, e.contentRect.width)));
    o.observe(ref.current);
    return () => o.disconnect();
  }, []);
  return [ref, width] as const;
}
function ticks(max: number) {
  const step =
    max <= 4
      ? 1
      : max <= 40
        ? 10
        : 10 ** Math.floor(Math.log10(max / 4)) *
          ([1, 2, 2.5, 5, 10].find((m) => m * 10 ** Math.floor(Math.log10(max / 4)) >= max / 4) ??
            10);
  const out: number[] = [];
  for (let t = 0; t <= Math.max(max, step * 4) + 1e-9; t += step) out.push(t);
  return out;
}
/**
 * Smooth path through points (Catmull-Rom → cubic Bézier). Control points are clamped between
 * each segment's ends so the curve never overshoots (e.g. never dips below zero).
 */
function smooth(points: [number, number][]) {
  if (points.length < 2) return '';
  let d = `M${points[0]![0]},${points[0]![1]}`;
  for (let i = 0; i < points.length - 1; i++) {
    const [p0, p1, p2, p3] = [
      points[i - 1] ?? points[i]!,
      points[i]!,
      points[i + 1]!,
      points[i + 2] ?? points[i + 1]!,
    ];
    const [lo, hi] = [Math.min(p1[1], p2[1]), Math.max(p1[1], p2[1])];
    const clamp = (v: number) => Math.min(hi, Math.max(lo, v));
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, clamp(p1[1] + (p2[1] - p0[1]) / 6)];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, clamp(p2[1] - (p3[1] - p1[1]) / 6)];
    d += `C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${p2[0]},${p2[1]}`;
  }
  return d;
}

/** Bookings (or revenue) for Mon–Sun; the selected day's column is highlighted. */
export function WeekChart({
  data,
  highlight,
  format,
  axis,
}: {
  data: { date: string; value: number }[];
  highlight: string;
  format: (v: number) => string;
  axis: (v: number) => string;
}) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const height = 240;
  const pad = { top: 26, right: 26, bottom: 30, left: 40 };
  const t = ticks(Math.max(...data.map((d) => d.value), 0));
  const top = t.at(-1)!;
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const band = innerW / data.length;
  const x = (i: number) => pad.left + band * i + band / 2;
  const y = (v: number) => pad.top + innerH - (v / top) * innerH;
  const pts = data.map((d, i) => [x(i), y(d.value)] as [number, number]);
  const line = smooth(pts);
  const area = `${line}L${x(data.length - 1)},${y(0)}L${x(0)},${y(0)}Z`;
  const hi = data.findIndex((d) => d.date === highlight);
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <svg
        width="100%"
        height={height}
        role="img"
        aria-label={`Weekly chart: ${data.map((d) => `${weekdayOf(d.date)} ${format(d.value)}`).join(', ')}`}
      >
        <defs>
          <linearGradient id="weekFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#16a34a" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#16a34a" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {t.map((v) => (
          <g key={v}>
            <line x1={pad.left} x2={width - pad.right} y1={y(v)} y2={y(v)} stroke="#e8eeeb" />
            <text
              x={pad.left - 12}
              y={y(v) + 4}
              textAnchor="end"
              fontSize="13"
              fill="#6b7773"
              className="num"
            >
              {axis(v)}
            </text>
          </g>
        ))}
        {data.map((_, i) => (
          <line key={i} x1={x(i)} x2={x(i)} y1={pad.top} y2={y(0)} stroke="#f0f3f1" />
        ))}
        {hi >= 0 && (
          <rect
            x={x(hi) - band * 0.3}
            y={pad.top}
            width={band * 0.6}
            height={innerH}
            fill="#c9f04c"
            opacity="0.28"
          />
        )}
        <path d={area} fill="url(#weekFill)" />
        <path d={line} fill="none" stroke="#16a34a" strokeWidth={2.5} strokeLinecap="round" />
        {data.map((d, i) => (
          <g key={d.date}>
            <text
              x={x(i)}
              y={y(d.value) - 12}
              textAnchor="middle"
              fontSize="13"
              fontWeight="650"
              fill="#0f1a17"
              className="num"
            >
              {format(d.value)}
            </text>
            <circle
              cx={x(i)}
              cy={y(d.value)}
              r={i === hi ? 7 : 5.5}
              fill="#16a34a"
              stroke="#fff"
              strokeWidth={2}
            />
            <text x={x(i)} y={height - 8} textAnchor="middle" fontSize="13" fill="#3f4b47">
              {weekdayOf(d.date)}
            </text>
            <rect
              x={x(i) - band / 2}
              y={pad.top}
              width={band}
              height={innerH}
              fill="transparent"
              tabIndex={0}
              aria-label={`${weekdayOf(d.date)}: ${format(d.value)}`}
              onPointerEnter={() => setHover(i)}
              onPointerLeave={() => setHover(null)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
            />
          </g>
        ))}
        <line x1={pad.left} x2={width - pad.right} y1={y(0)} y2={y(0)} stroke="#cfd8d4" />
      </svg>
      {hover !== null && (
        <div className="chart-tip" style={{ left: x(hover), top: y(data[hover]!.value) }}>
          <strong className="num">{format(data[hover]!.value)}</strong>
          <span className="muted">
            {weekdayOf(data[hover]!.date)} {data[hover]!.date.slice(5)}
          </span>
        </div>
      )}
    </div>
  );
}

const SOURCE_COLORS = ['#0b5d33', '#c9f04c', '#bfeccc'];
/** Booking sources; the legend always shows counts and shares, so colour is never the only cue. */
export function SourcesDonut({ items }: { items: { label: string; value: number }[] }) {
  const total = items.reduce((s, i) => s + i.value, 0);
  const size = 210;
  const r = 78;
  const stroke = 30;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="row" style={{ gap: 26, alignItems: 'center', flexWrap: 'nowrap' }}>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label={items.map((i) => `${i.label} ${i.value}`).join(', ')}
        style={{ flex: 'none' }}
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="#eef2f0"
          strokeWidth={stroke}
        />
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          {items.map((item, i) => {
            const len = total ? (item.value / total) * c : 0;
            const el =
              len > 0 ? (
                <circle
                  key={item.label}
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  fill="none"
                  stroke={SOURCE_COLORS[i]}
                  strokeWidth={stroke}
                  strokeDasharray={`${Math.max(0.5, len - (items.filter((x) => x.value).length > 1 ? 3 : 0))} ${c}`}
                  strokeDashoffset={-offset}
                />
              ) : null;
            offset += len;
            return el;
          })}
        </g>
        <text
          x="50%"
          y="48%"
          textAnchor="middle"
          fontSize="32"
          fontWeight="800"
          fill="#0f1a17"
          className="num"
        >
          {total}
        </text>
        <text x="50%" y="61%" textAnchor="middle" fontSize="15" fill="#3f4b47">
          bookings
        </text>
      </svg>
      <div className="stack" style={{ gap: 18, flex: 1 }}>
        {items.map((item, i) => (
          <div
            key={item.label}
            className="spread"
            style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}
          >
            <span className="row" style={{ gap: 12, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
              <i
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: '50%',
                  background: SOURCE_COLORS[i],
                  marginTop: 4,
                  flex: 'none',
                }}
                aria-hidden
              />
              <span>
                <span style={{ fontSize: 16 }}>{item.label}</span>
                <span className="muted" style={{ display: 'block' }}>
                  {item.value} booking{item.value === 1 ? '' : 's'}
                </span>
              </span>
            </span>
            <strong className="num" style={{ fontSize: 16 }}>
              {total ? Math.round((item.value / total) * 100) : 0}%
            </strong>
          </div>
        ))}
      </div>
    </div>
  );
}
