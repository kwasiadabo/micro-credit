import { validationError } from '../lib/errors.js';

/**
 * Validate request parts with Zod schemas. Parsed values replace the originals (query -> req.validatedQuery).
 *
 * Unknown keys are stripped (z.object default), so clients cannot smuggle extra fields (mass assignment).
 * PUT/PATCH are partial updates: after parsing, only keys the client actually sent are kept. Without this,
 * schema defaults (e.g. `active: true`, `penaltyMode: 'NONE'`) would silently overwrite stored values —
 * Zod 4 applies defaults inside optional fields.
 */
export function validate(schemas) {
  return (req, _res, next) => {
    const details = [];
    for (const part of ['params', 'query', 'body']) {
      if (!schemas[part]) continue;
      const raw = req[part] ?? {};
      const result = schemas[part].safeParse(raw);
      if (!result.success) {
        details.push(...result.error.issues.map((i) => ({ field: [part, ...i.path].join('.'), message: i.message })));
      } else if (part === 'query') {
        req.validatedQuery = result.data;
      } else if (part === 'body' && ['PUT', 'PATCH'].includes(req.method) && raw && typeof raw === 'object' && !Array.isArray(raw)) {
        req.body = Object.fromEntries(Object.entries(result.data).filter(([k]) => Object.hasOwn(raw, k)));
      } else {
        req[part] = result.data;
      }
    }
    if (details.length) return next(validationError(details));
    return next();
  };
}
