/**
 * Codes generated from names: "Market Women Weekly" → MWW, "Accra Central" → AC, "Susu" → SUS.
 * The server makes them unique (MWW, MWW2, MWW3 ...) and the forms show the same suggestion.
 */
const SKIP = new Set(['AND', 'OF', 'THE', 'FOR', 'A', 'AN', 'TO', 'IN', 'ON', 'LTD', 'LIMITED']);

export function codeFromName(name, { max = 6 } = {}) {
  const words = String(name ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  const useful = words.filter((w) => !SKIP.has(w));
  const list = useful.length ? useful : words;
  if (!list.length) return '';
  if (list.length === 1) return list[0].slice(0, Math.min(4, max));
  // Initials; numbers are kept whole (e.g. "Loan 2026" → L2026).
  const code = list.map((w) => (/^\d+$/.test(w) ? w : w[0])).join('');
  return code.slice(0, max);
}

/** First free code: base, base2, base3 ... (`taken` = codes already used). */
export function uniqueCode(base, taken, { max = 20 } = {}) {
  const used = new Set([...taken].map((c) => String(c).toUpperCase()));
  const b = (base || 'X').slice(0, max);
  if (!used.has(b)) return b;
  for (let n = 2; n < 10_000; n += 1) {
    const c = `${b.slice(0, max - String(n).length)}${n}`;
    if (!used.has(c)) return c;
  }
  throw new Error('No free code');
}

/** Chart of accounts: assets 1xxx, liabilities 2xxx, equity 3xxx, income 4xxx, expenses 5xxx. */
export const GL_RANGES = { ASSET: 1000, LIABILITY: 2000, EQUITY: 3000, INCOME: 4000, EXPENSE: 5000 };

/** Next free account code in a type's range, in steps of 10 after the highest one used (else the first gap). */
export function nextGlCode(type, taken) {
  const start = GL_RANGES[type];
  const used = new Set([...taken].filter((c) => /^\d{4}$/.test(c)).map(Number).filter((n) => n >= start && n < start + 1000));
  const top = used.size ? Math.max(...used) : start;
  const next = Math.floor(top / 10) * 10 + 10;
  if (next < start + 1000 && !used.has(next)) return String(next);
  for (let n = start + 10; n < start + 1000; n += 1) if (!used.has(n)) return String(n);
  throw new Error(`No free ${type.toLowerCase()} account code`);
}
