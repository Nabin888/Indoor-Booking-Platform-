import React, { useState } from 'react';
import { View } from 'react-native';
import Svg, {
  Circle,
  Defs,
  G,
  Line,
  LinearGradient,
  Path,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg';
import { Text } from '../components/ui';
import { k } from './kit';
import { weekday } from './api';

function ticks(max: number) {
  const step = max <= 4 ? 1 : max <= 40 ? 10 : Math.ceil(max / 4 / 10) * 10;
  const out: number[] = [];
  for (let t = 0; t <= Math.max(max, step * 4); t += step) out.push(t);
  return out;
}
/** Catmull-Rom curve with control points clamped per segment, so it never overshoots. */
function smooth(p: [number, number][]) {
  if (p.length < 2) return '';
  let d = `M${p[0]![0]},${p[0]![1]}`;
  for (let i = 0; i < p.length - 1; i++) {
    const [a, b, c, e] = [p[i - 1] ?? p[i]!, p[i]!, p[i + 1]!, p[i + 2] ?? p[i + 1]!];
    const [lo, hi] = [Math.min(b[1], c[1]), Math.max(b[1], c[1])];
    const cl = (v: number) => Math.min(hi, Math.max(lo, v));
    d += `C${b[0] + (c[0] - a[0]) / 6},${cl(b[1] + (c[1] - a[1]) / 6)} ${c[0] - (e[0] - b[0]) / 6},${cl(c[1] - (e[1] - b[1]) / 6)} ${c[0]},${c[1]}`;
  }
  return d;
}
/** Mon–Sun with a value on each point and the selected day highlighted (as on the web POS). */
export function WeekChart({
  data,
  highlight,
  format,
}: {
  data: { date: string; value: number }[];
  highlight: string;
  format: (v: number) => string;
}) {
  const [width, setWidth] = useState(320);
  const height = 200;
  const pad = { top: 24, right: 14, bottom: 26, left: 30 };
  const t = ticks(Math.max(0, ...data.map((d) => d.value)));
  const top = t.at(-1)!;
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const band = innerW / Math.max(1, data.length);
  const x = (i: number) => pad.left + band * i + band / 2;
  const y = (v: number) => pad.top + innerH - (v / top) * innerH;
  const line = smooth(data.map((d, i) => [x(i), y(d.value)]));
  const hi = data.findIndex((d) => d.date === highlight);
  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityLabel={data.map((d) => `${weekday(d.date)} ${format(d.value)}`).join(', ')}
    >
      <Svg width={width} height={height}>
        <Defs>
          <LinearGradient id="wk" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={k.line} stopOpacity={0.22} />
            <Stop offset="1" stopColor={k.line} stopOpacity={0.02} />
          </LinearGradient>
        </Defs>
        {t.map((v) => (
          <G key={v}>
            <Line x1={pad.left} x2={width - pad.right} y1={y(v)} y2={y(v)} stroke="#E8EEEB" />
            <SvgText x={pad.left - 8} y={y(v) + 4} fontSize={11} fill={k.muted} textAnchor="end">
              {String(v >= 1000 ? `${v / 1000}K` : v)}
            </SvgText>
          </G>
        ))}
        {hi >= 0 && (
          <Rect
            x={x(hi) - band * 0.32}
            y={pad.top}
            width={band * 0.64}
            height={innerH}
            fill={k.lime}
            opacity={0.3}
          />
        )}
        {data.length > 1 && (
          <Path d={`${line}L${x(data.length - 1)},${y(0)}L${x(0)},${y(0)}Z`} fill="url(#wk)" />
        )}
        <Path d={line} fill="none" stroke={k.line} strokeWidth={2.5} strokeLinecap="round" />
        {data.map((d, i) => (
          <G key={d.date}>
            <SvgText
              x={x(i)}
              y={y(d.value) - 10}
              fontSize={11}
              fontWeight="700"
              fill={k.ink}
              textAnchor="middle"
            >
              {format(d.value)}
            </SvgText>
            <Circle
              cx={x(i)}
              cy={y(d.value)}
              r={i === hi ? 5.5 : 4.5}
              fill={k.line}
              stroke="#fff"
              strokeWidth={2}
            />
            <SvgText x={x(i)} y={height - 6} fontSize={11} fill={k.ink2} textAnchor="middle">
              {weekday(d.date)}
            </SvgText>
          </G>
        ))}
      </Svg>
    </View>
  );
}
const COLORS = ['#0B5D33', '#C9F04C', '#BFECCC'];
export function SourcesDonut({ items }: { items: { label: string; value: number }[] }) {
  const total = items.reduce((s, i) => s + i.value, 0);
  const size = 148;
  const r = 54;
  const shown = items.filter((it) => it.value > 0).length;
  // Segments are arcs clockwise from 12 o'clock (no transforms, which react-native-svg web rejects).
  const point = (a: number) => `${size / 2 + r * Math.sin(a)},${size / 2 - r * Math.cos(a)}`;
  const arc = (from: number, to: number) =>
    `M${point(from)} A${r},${r} 0 ${to - from > Math.PI ? 1 : 0} 1 ${point(to)}`;
  let angle = 0;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
      <Svg
        width={size}
        height={size}
        accessibilityLabel={items.map((i) => `${i.label} ${i.value}`).join(', ')}
      >
        <Circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#EEF2F0" strokeWidth={22} />
        {items.map((it, i) => {
          if (!total || it.value <= 0) return null;
          const sweep = (it.value / total) * 2 * Math.PI;
          const from = angle;
          angle += sweep;
          if (shown === 1)
            return (
              <Circle
                key={it.label}
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={COLORS[i]}
                strokeWidth={22}
              />
            );
          return (
            <Path
              key={it.label}
              d={arc(from, from + Math.max(0.01, sweep - 0.04))}
              fill="none"
              stroke={COLORS[i]}
              strokeWidth={22}
            />
          );
        })}
        <SvgText
          x={size / 2}
          y={size / 2 + 4}
          fontSize={24}
          fontWeight="800"
          fill={k.ink}
          textAnchor="middle"
        >
          {String(total)}
        </SvgText>
        <SvgText x={size / 2} y={size / 2 + 22} fontSize={11} fill={k.ink2} textAnchor="middle">
          bookings
        </SvgText>
      </Svg>
      <View style={{ flex: 1, gap: 12 }}>
        {items.map((it, i) => (
          <View key={it.label} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
            <View
              style={{
                width: 12,
                height: 12,
                borderRadius: 6,
                backgroundColor: COLORS[i],
                marginTop: 4,
              }}
            />
            <View style={{ flex: 1 }}>
              <Text>{it.label}</Text>
              <Text style={{ fontSize: 12, lineHeight: 16, color: k.muted }}>
                {it.value} booking{it.value === 1 ? '' : 's'}
              </Text>
            </View>
            <Text weight="bold">{total ? Math.round((it.value / total) * 100) : 0}%</Text>
          </View>
        ))}
      </View>
    </View>
  );
}
