import { codeFromName, uniqueCode } from '@mc/shared';

/**
 * The code to save: the one typed (upper-cased), or one made from the name and made unique in `Model.field`.
 * A typed code that is already used is refused by the caller's unique index / check.
 */
export async function codeFor(Model, { code, name }, { field = 'code', max = 20, transaction } = {}) {
  const typed = String(code ?? '').trim().toUpperCase();
  if (typed) return typed;
  const rows = await Model.findAll({ attributes: [field], raw: true, transaction });
  return uniqueCode(codeFromName(name) || 'X', rows.map((r) => r[field]), { max });
}

/** Charge codes inside one product: typed, or made from the charge name, unique in the list. */
export function chargeCodes(charges) {
  const used = [];
  return charges.map((c) => {
    const code = String(c.code ?? '').trim().toUpperCase() || uniqueCode(codeFromName(c.name, { max: 8 }) || 'CHG', used);
    used.push(code);
    return { ...c, code };
  });
}
