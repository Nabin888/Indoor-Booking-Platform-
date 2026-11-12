'use client';
import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { dayKey } from '@/lib/format';
import { Button, Empty } from './ui';

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new ResizeObserver(
      ([entry]) => entry && setWidth(Math.max(240, entry.contentRect.width)),
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}
/** Clean axis ticks (0, 2K, 4K…) with at most five lines. Counts never get fractional steps. */
export function niceTicks(max: number, integer = false) {
  if (max <= 0) return [0, 1];
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const nice = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? power * 10;
  const step = integer ? Math.max(1, Math.ceil(nice)) : nice;
  const ticks: number[] = [];
  for (let t = 0; t <= max + step * 0.0001; t += step) ticks.push(t);
  if (ticks.at(-1)! < max) ticks.push(ticks.at(-1)! + step);
  return ticks;
}

/** Card with a title and a chart/table switch: every value is reachable without hovering. */
export function ChartCard({
  title,
  subtitle,
  table,
  children,
  actions,
}: {
  title: string;
  subtitle?: string;
  table: { head: string[]; rows: (string | number)[][] };
  children: ReactNode;
  actions?: ReactNode;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>{title}</h2>
          {subtitle && (
            <p className="small muted" style={{ marginTop: 2 }}>
              {subtitle}
            </p>
          )}
        </div>
        <div className="row">
          {actions}
          <Button
            size="sm"
            variant="ghost"
            aria-pressed={asTable}
            onClick={() => setAsTable((v) => !v)}
          >
            {asTable ? 'Chart' : 'Table'}
          </Button>
        </div>
      </div>
      <div className="card-pad">
        {asTable ? (
          <div className="table-wrap" style={{ maxHeight: 260, overflowY: 'auto' }}>
            <table className="data">
              <thead>
                <tr>
                  {table.head.map((h, i) => (
                    <th key={h} className={i ? 'right' : undefined}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((r, i) => (
                  <tr key={i}>
                    {r.map((c, j) => (
                      <td key={j} className={j ? 'right num' : undefined}>
                        {c}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          children
        )}
      </div>
    </section>
  );
}

type Point = { date: string; value: number };
const PAD = { top: 12, right: 12, bottom: 26, left: 56 };
/** Single-series trend: 2px line over a 10% wash, crosshair readout on hover and arrow keys. */
export function TrendChart({
  data,
  format,
  axisFormat,
  label,
  height = 220,
  emptyTitle = 'No data in this range',
}: {
  data: Point[];
  format: (v: number) => string;
  axisFormat: (v: number) => string;
  label: string;
  height?: number;
  emptyTitle?: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  // An all-zero line would only draw an axis; say so plainly instead.
  if (!data.some((d) => d.value !== 0))
    return (
      <div style={{ height, display: 'grid', placeItems: 'center' }}>
        <Empty title={emptyTitle} />
      </div>
    );
  const ticks = niceTicks(Math.max(...data.map((d) => d.value)));
  const top = ticks.at(-1)!;
  const innerW = width - PAD.left - PAD.right;
  const innerH = height - PAD.top - PAD.bottom;
  const x = (i: number) =>
    PAD.left + (data.length === 1 ? innerW / 2 : (i / (data.length - 1)) * innerW);
  const y = (v: number) => PAD.top + innerH - (v / top) * innerH;
  const line = data
    .map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d.value).toFixed(1)}`)
    .join('');
  const area = `${line}L${x(data.length - 1)},${y(0)}L${x(0)},${y(0)}Z`;
  const every = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(innerW / 90))));
  const point = active === null ? null : data[active];
  return (
    <div className="chart" ref={ref} style={{ height }}>
      <svg
        height={height}
        role="img"
        aria-label={`${label}. Use left and right arrow keys to read each day.`}
        tabIndex={0}
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const ratio = (e.clientX - box.left - PAD.left) / innerW;
          setActive(Math.max(0, Math.min(data.length - 1, Math.round(ratio * (data.length - 1)))));
        }}
        onPointerLeave={() => setActive(null)}
        onFocus={() => setActive(data.length - 1)}
        onBlur={() => setActive(null)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') setActive((a) => Math.max(0, (a ?? data.length - 1) - 1));
          if (e.key === 'ArrowRight') setActive((a) => Math.min(data.length - 1, (a ?? 0) + 1));
        }}
      >
        <g className="grid">
          {ticks.map((t) => (
            <line key={t} x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} />
          ))}
        </g>
        {ticks.map((t) => (
          <text key={t} x={PAD.left - 8} y={y(t) + 4} textAnchor="end" className="num">
            {axisFormat(t)}
          </text>
        ))}
        {data.map((d, i) =>
          i % every === 0 || i === data.length - 1 ? (
            <text key={d.date} x={x(i)} y={height - 6} textAnchor="middle">
              {dayKey(d.date)}
            </text>
          ) : null,
        )}
        <path d={area} fill="var(--series-1)" opacity={0.1} />
        <path
          d={line}
          fill="none"
          stroke="var(--series-1)"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <line className="baseline" x1={PAD.left} x2={width - PAD.right} y1={y(0)} y2={y(0)} />
        {point && active !== null && (
          <>
            <line
              x1={x(active)}
              x2={x(active)}
              y1={PAD.top}
              y2={y(0)}
              stroke="var(--axis)"
              strokeWidth={1}
            />
            <circle
              cx={x(active)}
              cy={y(point.value)}
              r={5}
              fill="var(--series-1)"
              stroke="var(--surface)"
              strokeWidth={2}
            />
          </>
        )}
      </svg>
      {point && active !== null && (
        <div
          className="chart-tip"
          style={{ left: Math.min(Math.max(x(active), 70), width - 70), top: y(point.value) }}
        >
          <strong className="num">{format(point.value)}</strong>
          <span className="tip-label">{dayKey(point.date)}</span>
        </div>
      )}
    </div>
  );
}

/** Daily counts as columns (≤24px, 4px rounded tops, square at the baseline, 2px gaps). */
export function ColumnChart({
  data,
  format,
  label,
  height = 180,
  emptyTitle = 'None in this range',
}: {
  data: Point[];
  format: (v: number) => string;
  label: string;
  height?: number;
  emptyTitle?: string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  if (!data.some((d) => d.value !== 0))
    return (
      <div style={{ height, display: 'grid', placeItems: 'center' }}>
        <Empty title={emptyTitle} />
      </div>
    );
  const ticks = niceTicks(Math.max(...data.map((d) => d.value)), true);
  const top = ticks.at(-1)!;
  const pad = { ...PAD, left: 36 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const band = innerW / data.length;
  const barW = Math.max(2, Math.min(24, band - 2));
  const y = (v: number) => pad.top + innerH - (v / top) * innerH;
  const every = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(innerW / 90))));
  const point = active === null ? null : data[active];
  return (
    <div className="chart" ref={ref} style={{ height }}>
      <svg height={height} role="img" aria-label={label}>
        <g className="grid">
          {ticks.map((t) => (
            <line key={t} x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} />
          ))}
        </g>
        {ticks.map((t) => (
          <text key={t} x={pad.left - 8} y={y(t) + 4} textAnchor="end" className="num">
            {format(t)}
          </text>
        ))}
        {data.map((d, i) => {
          const cx = pad.left + band * i + band / 2;
          const h = y(0) - y(d.value);
          const r = Math.min(4, h, barW / 2);
          const left = cx - barW / 2;
          const path =
            h <= 0
              ? ''
              : `M${left},${y(0)}V${y(d.value) + r}Q${left},${y(d.value)} ${left + r},${y(d.value)}H${left + barW - r}Q${left + barW},${y(d.value)} ${left + barW},${y(d.value) + r}V${y(0)}Z`;
          return (
            <g key={d.date}>
              {path && (
                <path
                  d={path}
                  fill="var(--series-1)"
                  opacity={active === null || active === i ? 1 : 0.55}
                />
              )}
              <rect
                x={pad.left + band * i}
                y={pad.top}
                width={band}
                height={innerH}
                fill="transparent"
                tabIndex={0}
                aria-label={`${dayKey(d.date)}: ${format(d.value)}`}
                onPointerEnter={() => setActive(i)}
                onPointerLeave={() => setActive(null)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
              />
              {(i % every === 0 || i === data.length - 1) && (
                <text x={cx} y={height - 6} textAnchor="middle">
                  {dayKey(d.date)}
                </text>
              )}
            </g>
          );
        })}
        <line className="baseline" x1={pad.left} x2={width - pad.right} y1={y(0)} y2={y(0)} />
      </svg>
      {point && active !== null && (
        <div
          className="chart-tip"
          style={{
            left: Math.min(Math.max(pad.left + band * active + band / 2, 70), width - 70),
            top: y(point.value),
          }}
        >
          <strong className="num">{format(point.value)}</strong>
          <span className="tip-label">{dayKey(point.date)}</span>
        </div>
      )}
    </div>
  );
}

/** Ranked horizontal bars, one colour (nominal categories), value at the tip. */
export function BarList({
  rows,
  format,
}: {
  rows: { key: string; label: string; value: number; href?: string; detail?: string }[];
  format: (v: number) => string;
}) {
  if (!rows.length) return <Empty title="No data in this range" />;
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <div>
      {rows.map((r) => (
        <div
          key={r.key}
          className="bar-row"
          tabIndex={0}
          title={`${r.label}: ${format(r.value)}${r.detail ? ` · ${r.detail}` : ''}`}
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {r.href ? <Link href={r.href}>{r.label}</Link> : r.label}
          </span>
          <div className="bar-track">
            <div
              className="bar-fill"
              style={{ width: `${(r.value / max) * 100}%`, maxHeight: 24 }}
            />
          </div>
          <span className="num small" style={{ minWidth: 84, textAlign: 'right' }}>
            {format(r.value)}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Part-to-whole for at most four segments. The legend always carries the values. */
export function Donut({
  segments,
  total,
  centerLabel,
}: {
  segments: { label: string; value: number; color: 1 | 2 | 3 | 4 }[];
  total: number;
  centerLabel: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  if (!total) return <Empty title="No bookings in this range" />;
  const size = 168;
  const r = 66;
  const stroke = 22;
  const c = 2 * Math.PI * r;
  const gap = segments.filter((s) => s.value > 0).length > 1 ? 2 : 0;
  let offset = 0;
  return (
    <div className="row" style={{ gap: 24, alignItems: 'center', flexWrap: 'nowrap' }}>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label={`${centerLabel}: ${segments.map((s) => `${s.label} ${s.value}`).join(', ')}`}
        style={{ flex: 'none' }}
      >
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          {segments.map((s, i) => {
            const length = (s.value / total) * c;
            const el = s.value > 0 && (
              <circle
                key={s.label}
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={`var(--series-${s.color})`}
                strokeWidth={active === i ? stroke + 4 : stroke}
                strokeDasharray={`${Math.max(0.5, length - gap)} ${c}`}
                strokeDashoffset={-offset}
                onPointerEnter={() => setActive(i)}
                onPointerLeave={() => setActive(null)}
              />
            );
            offset += length;
            return el;
          })}
        </g>
        <text
          x="50%"
          y="47%"
          textAnchor="middle"
          style={{ fontSize: 24, fontWeight: 650, fill: 'var(--text)' }}
          className="num"
        >
          {active === null
            ? total.toLocaleString('en-IN')
            : segments[active]!.value.toLocaleString('en-IN')}
        </text>
        <text x="50%" y="60%" textAnchor="middle" style={{ fontSize: 12, fill: 'var(--muted)' }}>
          {active === null ? centerLabel : segments[active]!.label}
        </text>
      </svg>
      <div className="stack" style={{ gap: 10 }}>
        {segments.map((s, i) => (
          <div
            key={s.label}
            className="row"
            style={{ gap: 8, flexWrap: 'nowrap' }}
            onPointerEnter={() => setActive(i)}
            onPointerLeave={() => setActive(null)}
          >
            <i
              style={{
                width: 10,
                height: 10,
                borderRadius: 3,
                background: `var(--series-${s.color})`,
                flex: 'none',
              }}
              aria-hidden
            />
            <span style={{ minWidth: 120 }}>{s.label}</span>
            <strong className="num">{s.value.toLocaleString('en-IN')}</strong>
            <span className="small muted num">{((s.value / total) * 100).toFixed(0)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}
