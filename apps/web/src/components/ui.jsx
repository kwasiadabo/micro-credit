import { forwardRef, useEffect, useLayoutEffect, useRef, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import { ChevronLeft, ChevronRight, Info, Loader2, X } from 'lucide-react';

export const cx = clsx;

const variants = {
  primary: 'bg-brand-700 text-white hover:bg-brand-800 shadow-xs',
  secondary: 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 shadow-xs',
  danger: 'bg-rose-600 text-white hover:bg-rose-700 shadow-xs',
  success: 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs',
  ghost: 'text-slate-600 hover:bg-slate-100',
};

export const Button = forwardRef(function Button({ variant = 'primary', size = 'md', loading, icon: Icon, className, children, disabled, ...props }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      disabled={disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        size === 'sm' ? 'px-2.5 py-1.5 text-xs pointer-coarse:min-h-10 pointer-coarse:px-3' : 'px-3.5 py-2 text-sm pointer-coarse:min-h-11',
        variants[variant],
        className,
      )}
      {...props}
    >
      {loading ? <Loader2 className="size-4 animate-spin" /> : Icon ? <Icon className="size-4" /> : null}
      {children}
    </button>
  );
});

export function Field({ label, error, hint, children, className }) {
  return (
    <label className={cx('block', className)}>
      {label && <span className="label">{label}</span>}
      {children}
      {error ? <span className="mt-1 block text-xs text-rose-600">{error}</span> : hint ? <span className="mt-1 block text-xs text-slate-400">{hint}</span> : null}
    </label>
  );
}

export const Input = forwardRef(function Input({ className, ...props }, ref) {
  return <input ref={ref} className={cx('input', className)} {...props} />;
});

export const Select = forwardRef(function Select({ className, options = [], placeholder, children, ...props }, ref) {
  return (
    <select ref={ref} className={cx('input pr-8', className)} {...props}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
      {children}
    </select>
  );
});

export const Textarea = forwardRef(function Textarea({ className, ...props }, ref) {
  return <textarea ref={ref} rows={3} className={cx('input', className)} {...props} />;
});

/**
 * An explanation shown on hover (and when its ⓘ is focused or tapped) for the nearest `group/hint` ancestor:
 * put `group/hint relative` on the card and <Hint> inside it.
 */
/**
 * The (i) beside a label, and its explanation. It shows while the pointer is over the hint's card (the nearest
 * group/hint) or the button has focus. The explanation is drawn on top of the page, not inside the card,
 * so no other card, table edge or animation can cover or cut it; it sits under the card, or above it near the bottom of the screen.
 */
export function Hint({ text, className }) {
  const id = useId();
  const btn = useRef(null);
  const tip = useRef(null);
  const [pos, setPos] = useState(null);
  useEffect(() => {
    const el = btn.current;
    const host = el?.closest('.group\\/hint') ?? el?.parentElement;
    if (!host) return undefined;
    let hovered = false;
    let focused = false;
    const place = () => {
      const r = host.getBoundingClientRect();
      const left = Math.max(8, r.left + 8);
      const width = Math.max(200, Math.min(r.width - 16, window.innerWidth - left - 8));
      setPos({ left, width, below: r.bottom + 6, above: r.top - 6 });
    };
    const update = () => {
      if (hovered || focused) {
        place();
        window.addEventListener('scroll', place, true);
        window.addEventListener('resize', place);
      } else {
        setPos(null);
        window.removeEventListener('scroll', place, true);
        window.removeEventListener('resize', place);
      }
    };
    const on = (set) => () => { set(); update(); };
    const enter = on(() => { hovered = true; });
    const leave = on(() => { hovered = false; });
    const fin = on(() => { focused = true; });
    const fout = on(() => { focused = false; });
    host.addEventListener('mouseenter', enter);
    host.addEventListener('mouseleave', leave);
    el.addEventListener('focus', fin);
    el.addEventListener('blur', fout);
    return () => {
      host.removeEventListener('mouseenter', enter);
      host.removeEventListener('mouseleave', leave);
      el.removeEventListener('focus', fin);
      el.removeEventListener('blur', fout);
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, []);
  // Under the card if it fits on screen, otherwise above it.
  const [top, setTop] = useState(null);
  useLayoutEffect(() => {
    if (!pos || !tip.current) return;
    const h = tip.current.offsetHeight;
    setTop(pos.below + h > window.innerHeight - 8 && pos.above - h > 8 ? pos.above - h : pos.below);
  }, [pos, text]);
  if (!text) return null;
  const open = pos && top != null;
  return (
    <>
      <button ref={btn} type="button" aria-describedby={id} aria-label="What is this?" className="shrink-0 rounded-full text-slate-300 transition-colors hover:text-slate-500 focus-visible:text-brand-600 focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:outline-none" onClick={(e) => { e.preventDefault(); e.stopPropagation(); e.currentTarget.focus(); }}>
        <Info className="size-3.5" />
      </button>
      {createPortal(
        <span
          ref={tip}
          id={id}
          role="tooltip"
          style={pos ? { left: pos.left, width: pos.width, top: top ?? pos.below } : { left: 0, top: 0 }}
          className={cx(
            'pointer-events-none fixed z-[1000] rounded-lg bg-slate-900 px-3 py-2 text-left text-xs font-normal leading-relaxed text-white normal-case tracking-normal shadow-lg transition-opacity duration-150',
            open ? 'visible opacity-100' : 'invisible opacity-0',
            className,
          )}
        >
          {text}
        </span>,
        document.body,
      )}
    </>
  );
}

export function Card({ title, actions, children, className, bodyClassName, hint, id, style }) {
  return (
    <section id={id} style={style} className={cx('card', className)}>
      {(title || actions) && (
        <header className={cx('flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3', hint && 'group/hint relative')}>
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">{title}{hint && <Hint text={hint} className="max-w-md" />}</h2>
          <div className="flex items-center gap-2">{actions}</div>
        </header>
      )}
      <div className={bodyClassName ?? 'p-4'}>{children}</div>
    </section>
  );
}

export function PageHeader({ title, subtitle, actions, back }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {back}
        <h1 className="truncate text-xl font-semibold tracking-tight text-slate-900">{title}</h1>
        {subtitle && <div className="mt-0.5 text-sm text-slate-500">{subtitle}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

const tones = {
  slate: 'bg-slate-100 text-slate-700',
  blue: 'bg-sky-50 text-sky-700 ring-sky-600/20',
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  amber: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  red: 'bg-rose-50 text-rose-700 ring-rose-600/20',
  violet: 'bg-violet-50 text-violet-700 ring-violet-600/20',
};
export function Badge({ tone = 'slate', children, className }) {
  return <span className={cx('inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ring-slate-500/10', tones[tone], className)}>{children}</span>;
}

const STATUS_TONE = {
  IN_PROGRESS: 'blue', RESOLVED: 'green',
  PENDING: 'amber', APPROVED: 'blue', ACTIVE: 'green', CLOSED: 'slate', REJECTED: 'red', WRITTEN_OFF: 'red',
  PAID: 'green', CONFIRMING: 'blue', PARTIAL: 'blue', OVERDUE: 'red', VERIFIED: 'green', INACTIVE: 'slate', BLACKLISTED: 'red',
  COMPLETED: 'green', RUNNING: 'blue', FAILED: 'red', POSTED: 'green', RESTRUCTURED: 'violet', SUCCESSFUL: 'green', QUEUED: 'amber', SENT: 'green', SKIPPED: 'slate', KEPT: 'green', BROKEN: 'red', OPEN: 'amber',
  DUE: 'amber', NIL: 'slate', REVIEW: 'amber', CANCELLED: 'slate', SCHEDULED: 'violet', APPLIED: 'green', REFUNDED: 'slate', TO_SAVINGS: 'green', HELD: 'blue', RELEASED: 'slate', REALISED: 'violet', SUBMITTED: 'blue',
};
export function StatusBadge({ status }) {
  return <Badge tone={STATUS_TONE[status] ?? 'slate'}>{status?.replaceAll('_', ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}</Badge>;
}

export function Spinner({ className }) {
  return <Loader2 className={cx('size-5 animate-spin text-slate-400', className)} />;
}

export function Loading() {
  return (
    <div className="flex items-center justify-center py-16">
      <Spinner />
    </div>
  );
}

export function Empty({ title = 'Nothing here yet', children }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 text-center">
      <p className="text-sm font-medium text-slate-600">{title}</p>
      {children && <div className="mt-1 text-sm text-slate-400">{children}</div>}
    </div>
  );
}

export function ErrorBox({ error }) {
  if (!error) return null;
  return <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error.message}</div>;
}

/**
 * Data table. columns: [{ key, label, render?(row, i), align?: 'right', className? }]
 *
 * Rows are numbered (#) unless `numbered={false}` (data with its own sequence); pass `startIndex` on
 * paginated lists so numbering continues across pages.
 *
 * Small screens (below `lg`, i.e. phones and portrait tablets):
 *   mobile="cards"  (default) each row becomes a card. Column hints:
 *                     primary   — card title (default: first text column)
 *                     emphasis  — the key figure, shown large on the right of the title
 *                     hideOnMobile — omit from the card
 *                   key 'a' = actions (full-width footer), key 'sel' = selection checkbox,
 *                   other unlabeled columns (badges) sit under the title.
 *   mobile="scroll" keeps the table, pins the first column and shows a swipe hint (wide reports).
 */
export function Table({ columns, rows, onRowClick, empty, footer, rowKey = 'id', dense, numbered = true, startIndex = 0, mobile = 'cards', rowClassName }) {
  const cols = numbered
    ? [{ key: '__no', label: '#', align: 'right', className: 'w-10 text-xs text-slate-400', render: (_r, i) => startIndex + i + 1, hideOnMobile: true }, ...columns]
    : columns;
  const cell = (c, r, i) => (c.render ? c.render(r, i) : r[c.key] ?? '—');
  const table = (
    <table className="min-w-full divide-y divide-slate-100">
      <thead className="bg-slate-50/70">
        <tr>
          {cols.map((c, ci) => (
            <th key={c.key} className={cx('th', c.align === 'right' && 'text-right', mobile === 'scroll' && ci === 0 && 'max-lg:sticky max-lg:left-0 max-lg:z-10 max-lg:bg-slate-50', c.headClassName)}>
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100 bg-white">
        {rows?.length ? (
          rows.map((r, i) => (
            <tr key={r[rowKey] ?? i} onClick={onRowClick ? () => onRowClick(r) : undefined} className={cx(onRowClick && 'cursor-pointer hover:bg-brand-50/40', rowClassName?.(r))}>
              {cols.map((c, ci) => (
                <td key={c.key} className={cx('td', dense && 'py-1.5', c.align === 'right' && 'num', mobile === 'scroll' && ci === 0 && 'max-lg:sticky max-lg:left-0 max-lg:z-10 max-lg:bg-white max-lg:shadow-[1px_0_0_#f1f5f9]', c.className)}>
                  {cell(c, r, i)}
                </td>
              ))}
            </tr>
          ))
        ) : (
          <tr>
            <td colSpan={cols.length}>{empty ?? <Empty />}</td>
          </tr>
        )}
      </tbody>
      {footer && <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-semibold">{footer}</tfoot>}
    </table>
  );

  if (mobile === 'scroll') {
    return (
      <div className="relative">
        <div className="overflow-x-auto overscroll-x-contain">{table}</div>
        {rows?.length > 0 && <p className="px-4 py-2 text-[11px] text-slate-400 lg:hidden">Swipe sideways to see every column →</p>}
      </div>
    );
  }

  // Card layout pieces
  const isAction = (c) => c.key === 'a';
  const isSel = (c) => c.key === 'sel';
  const content = cols.filter((c) => !c.hideOnMobile && !isAction(c) && !isSel(c));
  const primary = content.find((c) => c.primary) ?? content.find((c) => c.label && c.align !== 'right' && !c.emphasis) ?? content[0];
  const emphasis = content.find((c) => c.emphasis && c !== primary);
  const badges = content.filter((c) => !c.label && c !== primary && c !== emphasis);
  const details = content.filter((c) => c.label && c !== primary && c !== emphasis);
  const actions = cols.find(isAction);
  const sel = cols.find(isSel);

  return (
    <>
      <div className="hidden overflow-x-auto lg:block">{table}</div>
      <div className="lg:hidden">
        {rows?.length ? (
          <ul className="grid gap-px bg-slate-100 sm:grid-cols-2 sm:[&>li:last-child:nth-child(odd)]:col-span-2">
            {rows.map((r, i) => {
              const act = actions && cell(actions, r, i);
              return (
                <li key={r[rowKey] ?? i} className={cx('flex flex-col bg-white', rowClassName?.(r))}>
                  <div
                    {...(onRowClick
                      ? { role: 'button', tabIndex: 0, onClick: () => onRowClick(r), onKeyDown: (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onRowClick(r)) }
                      : {})}
                    className={cx('flex w-full flex-1 flex-col gap-2.5 px-4 py-3.5 text-left', onRowClick && 'cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500 active:bg-brand-50/60')}
                  >
                    <div className="flex w-full items-start gap-3">
                      {sel && <span className="pt-0.5" onClick={(e) => e.stopPropagation()}>{cell(sel, r, i)}</span>}
                      <div className="min-w-0 flex-1 text-[15px] font-medium text-slate-900">
                        {numbered && <span className="mr-1.5 text-xs font-normal text-slate-400">{startIndex + i + 1}.</span>}
                        {primary && cell(primary, r, i)}
                      </div>
                      {emphasis && (
                        <div className="shrink-0 text-right">
                          <div className="text-[11px] text-slate-500">{emphasis.label}</div>
                          <div className="text-base font-semibold tabular-nums">{cell(emphasis, r, i)}</div>
                        </div>
                      )}
                    </div>
                    {badges.length > 0 && <div className="flex flex-wrap gap-1.5">{badges.map((c) => <span key={c.key}>{cell(c, r, i)}</span>)}</div>}
                    {(() => {
                      // Empty values ("—", blank, null) are left off the card to keep it scannable.
                      const filled = details.map((c) => [c, cell(c, r, i)]).filter(([, v]) => v != null && v !== false && v !== '' && v !== '—');
                      return filled.length > 0 && (
                        <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
                          {filled.map(([c, v]) => (
                            <div key={c.key} className="min-w-0">
                              <dt className="text-[11px] tracking-wide text-slate-500 uppercase">{c.mobileLabel ?? c.label}</dt>
                              <dd className="truncate text-sm text-slate-800 tabular-nums">{v}</dd>
                            </div>
                          ))}
                        </dl>
                      );
                    })()}
                  </div>
                  {act && <div className="flex flex-wrap justify-end gap-2 px-4 pb-3.5 [&>*]:flex-1 [&_button]:w-full" onClick={(e) => e.stopPropagation()}>{act}</div>}
                </li>
              );
            })}
          </ul>
        ) : (
          empty ?? <Empty />
        )}
      </div>
    </>
  );
}

export const pageStart = (meta) => (meta ? (meta.page - 1) * meta.pageSize : 0);

export function Pagination({ meta, onPage }) {
  if (!meta || meta.totalPages <= 1) return meta ? <p className="px-4 py-3 text-xs text-slate-500">{meta.total} record(s)</p> : null;
  return (
    <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
      <span>
        Page {meta.page} of {meta.totalPages} · {meta.total} records
      </span>
      <div className="flex gap-1">
        <Button size="sm" variant="secondary" icon={ChevronLeft} disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)} aria-label="Previous page" />
        <Button size="sm" variant="secondary" icon={ChevronRight} disabled={meta.page >= meta.totalPages} onClick={() => onPage(meta.page + 1)} aria-label="Next page" />
      </div>
    </div>
  );
}

/** Modal built on the native <dialog> element (focus trap + Esc for free). */
export function Modal({ open, onClose, title, children, footer, wide }) {
  const ref = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className={cx(
        'm-auto w-[calc(100%-2rem)] rounded-xl border border-slate-200 bg-white p-0 shadow-2xl backdrop:bg-slate-900/40',
        // Phones: bottom sheet, full width, thumb-reachable buttons
        'max-sm:mx-0 max-sm:mt-auto max-sm:mb-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0',
        wide ? 'max-w-3xl' : 'max-w-lg',
      )}
    >
      {open && (
        <div>
          <header className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
            <h3 id={titleId} className="text-base font-semibold">{title}</h3>
            <button type="button" onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Close">
              <X className="size-4" />
            </button>
          </header>
          <div className="max-h-[70vh] overflow-y-auto px-5 py-4 max-sm:max-h-[75dvh]">{children}</div>
          {footer && <footer className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))] max-sm:[&>*]:flex-1">{footer}</footer>}
        </div>
      )}
    </dialog>
  );
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="mb-4 flex gap-1 overflow-x-auto border-b border-slate-200">
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          onClick={() => onChange(t.value)}
          className={cx(
            '-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors',
            value === t.value ? 'border-brand-700 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-700',
          )}
        >
          {t.label}
          {t.count != null && <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 text-xs text-slate-600">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Stat({ label, value, sub, tone, icon: Icon, hint, children, className, style }) {
  return (
    <div style={style} className={cx('card p-4', hint && 'group/hint relative', className)}>
      <div className="flex items-start justify-between gap-2">
        <p className="flex min-w-0 items-center gap-1 text-xs font-medium text-slate-500"><span className="truncate">{label}</span>{hint && <Hint text={hint} />}</p>
        {Icon && <Icon className="size-4 shrink-0 text-slate-400" />}
      </div>
      <p className={cx('mt-1.5 text-xl font-semibold tabular-nums tracking-tight', tone === 'red' ? 'text-rose-600' : tone === 'green' ? 'text-emerald-600' : 'text-slate-900')}>{value}</p>
      {sub && <p className="mt-0.5 text-xs text-slate-500">{sub}</p>}
      {children}
    </div>
  );
}

export function DescList({ items, cols = 2 }) {
  return (
    <dl className={cx('grid grid-cols-2 gap-x-6 gap-y-3', cols === 3 ? 'md:grid-cols-3' : cols === 4 ? 'lg:grid-cols-4' : '')}>
      {items.filter(Boolean).map(([k, v]) => (
        <div key={k} className="min-w-0">
          <dt className="text-xs text-slate-500">{k}</dt>
          <dd className="mt-0.5 truncate text-sm font-medium text-slate-900">{v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}
