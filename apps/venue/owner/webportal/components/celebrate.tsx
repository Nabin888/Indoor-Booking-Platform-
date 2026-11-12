'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { dayPill, money, timeRange } from '@/lib/format';
import type { BookingDetail } from '@/lib/types';
import { useDashboard } from '@/components/frame';
import { Button } from '@/components/ui';

const COLORS = ['#c9f04c', '#16a34a', '#0b5d33', '#facc15', '#38bdf8', '#ffffff'];
const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** One-shot confetti burst from the top of the screen. Skipped for reduced motion. */
function Confetti() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || reducedMotion()) return;
    const dpr = window.devicePixelRatio || 1;
    const resize = () => {
      canvas.width = innerWidth * dpr;
      canvas.height = innerHeight * dpr;
    };
    resize();
    addEventListener('resize', resize);
    const pieces = Array.from({ length: 160 }, (_, i) => ({
      x: innerWidth * (0.2 + Math.random() * 0.6),
      y: innerHeight * 0.32,
      vx: (Math.random() - 0.5) * 16,
      vy: -(8 + Math.random() * 12),
      size: 6 + Math.random() * 8,
      spin: Math.random() * Math.PI,
      vspin: (Math.random() - 0.5) * 0.4,
      color: COLORS[i % COLORS.length]!,
      round: i % 4 === 0,
    }));
    let frame = 0;
    let raf = 0;
    const tick = () => {
      frame++;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      for (const p of pieces) {
        p.vy += 0.35;
        p.vx *= 0.985;
        p.x += p.vx;
        p.y += p.vy;
        p.spin += p.vspin;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.spin);
        ctx.globalAlpha = Math.max(0, 1 - frame / 170);
        ctx.fillStyle = p.color;
        if (p.round) {
          ctx.beginPath();
          ctx.arc(0, 0, p.size / 2.4, 0, Math.PI * 2);
          ctx.fill();
        } else ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
        ctx.restore();
      }
      if (frame < 170) raf = requestAnimationFrame(tick);
      else ctx.clearRect(0, 0, innerWidth, innerHeight);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener('resize', resize);
    };
  }, []);
  return <canvas ref={ref} className="confetti" aria-hidden />;
}

/** Counts up to `to` (paisa) once, so the money lands with a little drama. */
function CountUp({ to }: { to: number }) {
  const [value, setValue] = useState(() => (reducedMotion() ? to : 0));
  useEffect(() => {
    if (reducedMotion()) return setValue(to);
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 900);
      setValue(Math.round(to * (1 - Math.pow(1 - t, 3))));
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to]);
  return <>{money(value)}</>;
}

/** The moment after a counter booking: confetti, a stamped ticket and the next actions. */
export function BookedCelebration({
  booking,
  onNew,
}: {
  booking: BookingDetail;
  onNew: () => void;
}) {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(
    new Date(booking.startsAt),
  );
  const tally = useDashboard(day).data?.kpis.todaysBookings;
  const hours = booking.hours.length || 1;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'n' && !(e.target instanceof HTMLInputElement)) onNew();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [onNew]);
  return (
    <div className="celebrate">
      <Confetti />
      <div className="celebrate-badge" aria-hidden>
        <svg viewBox="0 0 80 80" width="88" height="88">
          <circle className="ring" cx="40" cy="40" r="34" />
          <path className="tick" d="M24 41l11 11 21-24" />
        </svg>
      </div>
      <p className="celebrate-kicker">Court booked</p>
      <h2 className="celebrate-title" role="status">
        Game on, {booking.customerName.split(' ')[0]}!
      </h2>
      {tally ? (
        <p className="muted">
          That&apos;s booking <strong className="num">#{tally}</strong> on {dayPill(day)}. Keep it
          rolling.
        </p>
      ) : null}
      <div className="ticket">
        <div className="ticket-main">
          <span className="ticket-label">Court</span>
          <strong className="ticket-court">{booking.courtName}</strong>
          <span className="ticket-when num">
            {dayPill(day)} · {timeRange(booking.startsAt, booking.endsAt)} · {hours} hour
            {hours === 1 ? '' : 's'}
          </span>
          <span className="ticket-label" style={{ marginTop: 10 }}>
            Player
          </span>
          <span>
            {booking.customerName} · <span className="num">{booking.customerPhone}</span>
          </span>
        </div>
        <div className="ticket-stub">
          <span className="ticket-label">Code</span>
          <strong className="num" style={{ letterSpacing: 1 }}>
            {booking.code}
          </strong>
          <span className={`stamp ${booking.outstanding ? 'due' : 'paid'}`}>
            {booking.outstanding ? 'Balance due' : 'Paid'}
          </span>
        </div>
      </div>
      <div className="celebrate-money">
        <div>
          <span>Total</span>
          <strong className="num">
            <CountUp to={booking.total} />
          </strong>
        </div>
        <div>
          <span>Received</span>
          <strong className="num" style={{ color: '#16a34a' }}>
            <CountUp to={booking.paid} />
          </strong>
        </div>
        <div>
          <span>Balance</span>
          <strong
            className="num"
            style={{ color: booking.outstanding ? 'var(--danger)' : undefined }}
          >
            <CountUp to={booking.outstanding} />
          </strong>
        </div>
      </div>
      <div className="row" style={{ justifyContent: 'center' }}>
        <Link className="btn btn-primary btn-lg" href={`/invoice/${booking.id}`}>
          Print receipt
        </Link>
        <Link className="btn btn-lg" href={`/bookings/${booking.id}`}>
          View booking
        </Link>
        <Button size="lg" variant="outline" onClick={onNew}>
          Next booking <kbd>N</kbd>
        </Button>
      </div>
    </div>
  );
}
