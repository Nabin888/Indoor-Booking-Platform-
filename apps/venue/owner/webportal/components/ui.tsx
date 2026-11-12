'use client';
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Icon, type IconName } from './icons';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'outline' | 'danger' | 'ghost' | 'default';
  size?: 'sm' | 'md' | 'lg';
  icon?: IconName;
  busy?: boolean;
};
export function Button({
  variant = 'default',
  size = 'md',
  icon,
  busy,
  children,
  className,
  disabled,
  ...rest
}: ButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={[
        'btn',
        variant !== 'default' && `btn-${variant}`,
        size !== 'md' && `btn-${size}`,
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {icon && <Icon name={icon} size={size === 'sm' ? 15 : 18} />}
      {busy ? 'Working…' : children}
    </button>
  );
}
export function Head({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="head">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div className="row">{actions}</div>}
    </div>
  );
}
export function Card({
  title,
  actions,
  children,
  pad = true,
  className,
}: {
  title?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  pad?: boolean;
  className?: string;
}) {
  return (
    <section className={['card', className].filter(Boolean).join(' ')}>
      {(title || actions) && (
        <div className="spread" style={{ padding: '18px 20px 10px' }}>
          {typeof title === 'string' ? <h2 className="card-title">{title}</h2> : title}
          {actions && <div className="row">{actions}</div>}
        </div>
      )}
      <div
        className={pad ? 'card-pad' : undefined}
        style={pad && title ? { paddingTop: 6 } : undefined}
      >
        {children}
      </div>
    </section>
  );
}
export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
export function Segment<T extends string>({
  value,
  onChange,
  items,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  items: { value: T; label: string }[];
  label: string;
}) {
  return (
    <div className="segment" role="group" aria-label={label}>
      {items.map((i) => (
        <button
          key={i.value}
          type="button"
          aria-pressed={i.value === value}
          onClick={() => onChange(i.value)}
        >
          {i.label}
        </button>
      ))}
    </div>
  );
}
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {children}
    </div>
  );
}
export function Failed({ error, retry }: { error: unknown; retry?: () => void }) {
  return (
    <div className="empty" role="alert">
      <strong>
        {(error as { status?: number })?.status === 403
          ? 'You do not have access to this'
          : 'Could not load this'}
      </strong>
      <div>{error instanceof Error ? error.message : 'Something went wrong.'}</div>
      {retry && (
        <div style={{ marginTop: 10 }}>
          <Button size="sm" onClick={retry}>
            Try again
          </Button>
        </div>
      )}
    </div>
  );
}
export function Loading({ rows = 5 }: { rows?: number }) {
  return (
    <div className="stack" style={{ padding: 16, gap: 12 }} role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton" style={{ height: 18, width: `${92 - (i % 3) * 14}%` }} />
      ))}
    </div>
  );
}
export function Dialog({
  title,
  description,
  children,
  footer,
  onClose,
  wide,
}: {
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current
      ?.querySelector<HTMLElement>('input, select, textarea, button:not([data-close])')
      ?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus();
    };
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="dialog"
        style={wide ? { width: 'min(720px, 100%)' } : undefined}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        ref={ref}
      >
        <div className="dialog-head">
          <h2 id={id}>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        {children && <div className="dialog-body">{children}</div>}
        {footer && <div className="dialog-foot">{footer}</div>}
      </div>
    </div>
  );
}
const STATE: Record<string, { label: string; tone: string; icon?: IconName }> = {
  UPCOMING: { label: 'Upcoming', tone: 'info', icon: 'clock' },
  IN_PLAY: { label: 'In play', tone: 'ok', icon: 'courtLive' },
  CHECKED_IN: { label: 'Checked in', tone: 'ok', icon: 'checkCircle' },
  COMPLETED: { label: 'Completed', tone: '', icon: 'checkCircle' },
  AWAITING_PAYMENT: { label: 'Awaiting payment', tone: 'warn', icon: 'clock' },
  CANCELLED: { label: 'Cancelled', tone: 'danger' },
  REFUND_PENDING: { label: 'Refund pending', tone: 'warn' },
  REFUNDED: { label: 'Refunded', tone: '' },
  EXPIRED: { label: 'Expired', tone: '' },
};
export function StatePill({ state }: { state: string }) {
  const s = STATE[state] ?? { label: state, tone: '' };
  return (
    <span className={`pill ${s.tone}`}>
      {s.icon && <Icon name={s.icon} size={15} />}
      {s.label}
    </span>
  );
}
const PAY: Record<string, { label: string; tone: string }> = {
  PAID: { label: 'Paid', tone: 'ok' },
  PARTIAL: { label: 'Partial', tone: 'warn' },
  UNPAID: { label: 'Unpaid', tone: 'danger' },
  AWAITING: { label: 'Online pending', tone: 'info' },
};
export function PayPill({ state }: { state: string }) {
  const p = PAY[state] ?? { label: state, tone: '' };
  return <span className={`pill ${p.tone}`}>{p.label}</span>;
}
export const ChannelIcon = ({ channel }: { channel: string }) => (
  <Icon
    name={channel === 'PHONE' ? 'phone' : channel === 'WALK_IN' ? 'walkin' : 'mobile'}
    size={18}
  />
);
