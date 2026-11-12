'use client';
import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Icon, type IconName } from './icons';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'danger' | 'ghost' | 'default';
  size?: 'sm' | 'md';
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
        size === 'sm' && 'btn-sm',
        !children && 'icon-btn',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {icon && <Icon name={icon} size={size === 'sm' ? 15 : 17} />}
      {busy ? 'Working…' : children}
    </button>
  );
}
export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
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
        <div className="card-head">
          {typeof title === 'string' ? <h2>{title}</h2> : title}
          {actions && <div className="row">{actions}</div>}
        </div>
      )}
      <div className={pad ? 'card-pad' : undefined}>{children}</div>
    </section>
  );
}
const TONES: Record<string, 'ok' | 'warn' | 'danger' | 'info' | undefined> = {
  APPROVED: 'ok',
  ACTIVE: 'ok',
  LIVE: 'ok',
  CONFIRMED: 'ok',
  CHECKED_IN: 'ok',
  COMPLETED: 'ok',
  VERIFIED: 'ok',
  SENT: 'ok',
  DELIVERED: 'ok',
  PUBLISHED: 'ok',
  SUBMITTED: 'info',
  UNDER_REVIEW: 'info',
  SCHEDULED: 'info',
  SENDING: 'info',
  REQUESTED: 'info',
  IN_PROGRESS: 'info',
  PENDING_APPROVAL: 'info',
  CHANGES_REQUESTED: 'warn',
  PAYMENT_PENDING: 'warn',
  REFUND_PENDING: 'warn',
  INVITED: 'warn',
  PENDING: 'warn',
  ABANDONED: 'warn',
  EXPIRED: undefined,
  REJECTED: 'danger',
  SUSPENDED: 'danger',
  CANCELLED: undefined,
  FAILED: 'danger',
  DISABLED: undefined,
  ARCHIVED: undefined,
  REFUNDED: undefined,
};
/** Status always shows its text, so it never relies on colour alone. */
export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const text = label ?? status.charAt(0) + status.slice(1).toLowerCase().replace(/_/g, ' ');
  return <span className={['badge', TONES[status]].filter(Boolean).join(' ')}>{text}</span>;
}
export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && !error && <small>{hint}</small>}
      {error && (
        <small className="error" role="alert">
          {error}
        </small>
      )}
    </label>
  );
}
export function Empty({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {children && <div>{children}</div>}
      {action}
    </div>
  );
}
export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  const status = (error as { status?: number })?.status;
  return (
    <div className="empty" role="alert">
      <strong>{status === 403 ? 'You do not have access to this' : 'Could not load this'}</strong>
      <div>{error instanceof Error ? error.message : 'Something went wrong.'}</div>
      {retry && status !== 403 && (
        <Button size="sm" onClick={retry}>
          Try again
        </Button>
      )}
    </div>
  );
}
export function Skeleton({
  height = 16,
  width = '100%',
}: {
  height?: number;
  width?: number | string;
}) {
  return <div className="skeleton" style={{ height, width }} aria-hidden />;
}
export function LoadingRows({ rows = 6 }: { rows?: number }) {
  return (
    <div className="stack" style={{ padding: 16, gap: 12 }} aria-label="Loading" role="status">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} height={18} width={`${90 - (i % 3) * 12}%`} />
      ))}
    </div>
  );
}
export function Tabs<T extends string>({
  value,
  onChange,
  items,
}: {
  value: T;
  onChange: (v: T) => void;
  items: { value: T; label: string; count?: number }[];
}) {
  return (
    <div className="tabs" role="tablist">
      {items.map((item) => (
        <button
          key={item.value}
          role="tab"
          className="tab"
          aria-selected={item.value === value}
          onClick={() => onChange(item.value)}
        >
          {item.label}
          {item.count !== undefined && <span className="count num">{item.count}</span>}
        </button>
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
    const first = ref.current?.querySelector<HTMLElement>(
      'input, textarea, select, button:not([data-close])',
    );
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab' && ref.current) {
        const focusable = [
          ...ref.current.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href]'),
        ].filter((el) => !el.hasAttribute('disabled'));
        const [head, tail] = [focusable[0], focusable.at(-1)];
        if (e.shiftKey && document.activeElement === head) {
          e.preventDefault();
          tail?.focus();
        } else if (!e.shiftKey && document.activeElement === tail) {
          e.preventDefault();
          head?.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previous?.focus();
    };
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className={['dialog', wide && 'wide'].filter(Boolean).join(' ')}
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
export function Stat({
  label,
  value,
  delta,
  hero,
  hint,
}: {
  label: string;
  value: ReactNode;
  delta?: { text: string; tone: 'good' | 'bad' | 'flat' } | null;
  hero?: boolean;
  hint?: ReactNode;
}) {
  return (
    <div className={['card', 'stat', hero && 'stat-hero'].filter(Boolean).join(' ')}>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {delta && <span className={`delta ${delta.tone}`}>{delta.text}</span>}
      {hint && <span className="small muted">{hint}</span>}
    </div>
  );
}
/** Signed change vs the previous period; colour = direction × whether up is good. */
export function deltaOf(
  current: number | null | undefined,
  previous: number | null | undefined,
  upIsGood = true,
) {
  if (current === null || current === undefined || previous === null || previous === undefined)
    return null;
  if (previous === 0)
    return current === 0
      ? { text: 'No change vs previous period', tone: 'flat' as const }
      : { text: 'New vs previous period', tone: 'flat' as const };
  const change = (current - previous) / Math.abs(previous);
  if (Math.abs(change) < 0.005)
    return { text: 'No change vs previous period', tone: 'flat' as const };
  const up = change > 0;
  return {
    text: `${up ? '▲' : '▼'} ${Math.abs(change * 100).toFixed(1)}% vs previous period`,
    tone: up === upIsGood ? ('good' as const) : ('bad' as const),
  };
}
export function Pager({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="table-foot">
      <span className="num">
        {total === 0
          ? 'No results'
          : `${(page - 1) * pageSize + 1}–${Math.min(total, page * pageSize)} of ${total.toLocaleString('en-IN')}`}
      </span>
      <div className="row">
        <Button size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <span className="num">
          Page {page} of {pages}
        </span>
        <Button size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}
