'use client';
import { useMemo, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Empty, ErrorState, LoadingRows } from './ui';

export type Column<T> = {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  /** Enables sorting of the loaded rows by this value. */
  sort?: (row: T) => string | number | null;
  align?: 'right';
  /** Columns marked optional can be hidden from the column menu. */
  optional?: boolean;
};
export function DataTable<T>({
  rows,
  columns,
  rowKey,
  loading,
  error,
  retry,
  href,
  empty,
  toolbar,
  footer,
  refetching,
}: {
  rows: T[] | undefined;
  columns: Column<T>[];
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: unknown;
  retry?: () => void;
  href?: (row: T) => string;
  empty?: { title: string; body?: ReactNode; action?: ReactNode };
  toolbar?: ReactNode;
  footer?: ReactNode;
  refetching?: boolean;
}) {
  const router = useRouter();
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState(false);
  const visible = columns.filter((c) => !hidden.has(c.key));
  const sorted = useMemo(() => {
    if (!rows || !sort) return rows;
    const column = columns.find((c) => c.key === sort.key);
    if (!column?.sort) return rows;
    return [...rows].sort((a, b) => {
      const [x, y] = [column.sort!(a), column.sort!(b)];
      if (x === y) return 0;
      if (x === null) return 1;
      if (y === null) return -1;
      return (x > y ? 1 : -1) * sort.dir;
    });
  }, [rows, sort, columns]);
  const optional = columns.filter((c) => c.optional);
  return (
    <div className="card">
      {(toolbar || optional.length > 0) && (
        <div className="toolbar">
          {toolbar}
          {optional.length > 0 && (
            <div style={{ marginLeft: 'auto', position: 'relative' }}>
              <Button size="sm" onClick={() => setMenu((v) => !v)} aria-expanded={menu}>
                Columns
              </Button>
              {menu && (
                <div
                  className="card"
                  style={{
                    position: 'absolute',
                    right: 0,
                    top: 36,
                    zIndex: 10,
                    padding: 10,
                    minWidth: 180,
                  }}
                >
                  {optional.map((c) => (
                    <label key={c.key} className="check" style={{ padding: '4px 2px' }}>
                      <input
                        type="checkbox"
                        checked={!hidden.has(c.key)}
                        onChange={() =>
                          setHidden((h) => {
                            const next = new Set(h);
                            if (next.has(c.key)) next.delete(c.key);
                            else next.add(c.key);
                            return next;
                          })
                        }
                      />
                      {c.header}
                    </label>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {error ? (
        <ErrorState error={error} retry={retry} />
      ) : loading && !rows ? (
        <LoadingRows />
      ) : !sorted?.length ? (
        <Empty title={empty?.title ?? 'Nothing here yet'} action={empty?.action}>
          {empty?.body}
        </Empty>
      ) : (
        <div className={['table-wrap', refetching && 'refetching'].filter(Boolean).join(' ')}>
          <table className="data">
            <thead>
              <tr>
                {visible.map((c) => (
                  <th
                    key={c.key}
                    className={c.align}
                    aria-sort={
                      sort?.key === c.key
                        ? sort.dir === 1
                          ? 'ascending'
                          : 'descending'
                        : undefined
                    }
                  >
                    {c.sort ? (
                      <button
                        onClick={() =>
                          setSort((s) =>
                            s?.key === c.key
                              ? s.dir === 1
                                ? { key: c.key, dir: -1 }
                                : null
                              : { key: c.key, dir: 1 },
                          )
                        }
                      >
                        {c.header}
                        <span aria-hidden>
                          {sort?.key === c.key ? (sort.dir === 1 ? '↑' : '↓') : '↕'}
                        </span>
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.map((row) => (
                <tr
                  key={rowKey(row)}
                  onClick={
                    href
                      ? (e) => {
                          if (!(e.target as HTMLElement).closest('a,button,input'))
                            router.push(href(row));
                        }
                      : undefined
                  }
                  style={href ? { cursor: 'pointer' } : undefined}
                >
                  {visible.map((c) => (
                    <td key={c.key} className={c.align}>
                      {c.render(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {footer}
    </div>
  );
}
