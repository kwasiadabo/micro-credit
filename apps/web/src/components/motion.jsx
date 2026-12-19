/**
 * Small motion kit for the dashboards: numbers that count to their value, bars that grow,
 * cards that rise in one after another. Everything is skipped for people whose device asks for less motion.
 */
import { useEffect, useRef, useState } from 'react';

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const easeOut = (t) => 1 - (1 - t) ** 3;

/** The value, counted up from the last one shown (from 0 the first time). */
export function useCountUp(value, duration = 900) {
  const target = Number.isFinite(value) ? value : 0;
  const [shown, setShown] = useState(reduced() ? target : 0);
  const from = useRef(reduced() ? target : 0);
  useEffect(() => {
    if (reduced() || from.current === target) {
      from.current = target;
      setShown(target);
      return undefined;
    }
    const start = performance.now();
    const begin = from.current;
    let frame;
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const v = begin + (target - begin) * easeOut(t);
      from.current = v;
      setShown(t === 1 ? target : v);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, duration]);
  return shown;
}

/** A number that counts to its value. format gets the rounded figure (money in minor units, a count, a percent). */
export function CountUp({ value, format = (v) => v.toLocaleString('en-GB'), decimals = 0 }) {
  const v = useCountUp(value);
  const k = 10 ** decimals;
  return <span className="tabular-nums">{format(Math.round(v * k) / k)}</span>;
}

/** True once the element has been on screen, so bars grow when they are seen, not before. */
export function useSeen() {
  const ref = useRef(null);
  const [seen, setSeen] = useState(reduced());
  useEffect(() => {
    if (seen || !ref.current || typeof IntersectionObserver === 'undefined') { setSeen(true); return undefined; }
    const io = new IntersectionObserver(([e]) => e.isIntersecting && (setSeen(true), io.disconnect()), { threshold: 0.2 });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [seen]);
  return [ref, seen];
}

/** A progress bar that grows to its share (0–100) and glides when the share changes. */
export function GrowBar({ share, className = 'h-2', barClassName = 'bg-brand-600', color, delay = 0, title }) {
  const [ref, seen] = useSeen();
  const w = Math.max(0, Math.min(100, share || 0));
  return (
    <div ref={ref} className={`overflow-hidden rounded-full bg-slate-100 ${className}`} title={title}>
      <div
        className={`h-full rounded-full transition-[width] duration-700 ease-out motion-reduce:transition-none ${barClassName}`}
        style={{ width: seen ? `${w}%` : 0, background: color, transitionDelay: `${delay}ms` }}
      />
    </div>
  );
}

/** Wraps children so they rise into place; i staggers siblings. */
export function Rise({ i = 0, className = '', children, as: Tag = 'div', ...rest }) {
  return <Tag className={`rise ${className}`} style={{ animationDelay: `${Math.min(i, 12) * 60}ms` }} {...rest}>{children}</Tag>;
}

/** A pulsing dot that says the figures refresh by themselves. */
export function LiveDot({ on = true, label }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
      <span className="relative flex size-2">
        {on && <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-75 motion-reduce:hidden" />}
        <span className={`relative inline-flex size-2 rounded-full ${on ? 'bg-emerald-500' : 'bg-slate-300'}`} />
      </span>
      {label}
    </span>
  );
}
