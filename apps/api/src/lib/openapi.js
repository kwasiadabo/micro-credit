/**
 * OpenAPI 3.1 description of the API, built from the routes themselves: every route's method and path, the Zod
 * schemas its `validate` middleware checks (query, path and body), and the permission `requirePermission` asks for.
 * It cannot fall behind the code. Served at GET /api/v1/openapi.json to signed-in users.
 */
import { z } from 'zod';
import { PRODUCT } from '@mc/shared';

/** "/^\/users\/?(?=\/|$)/i" -> "/users" (how Express 4 stores a router's mount path). */
function mountPath(layer) {
  if (layer.path) return layer.path;
  const src = layer.regexp?.source ?? '';
  if (src === '^\\/?$' || src === '^\\/?(?=\\/|$)') return '';
  return src.replace(/^\^/, '').replace(/\\\/\?\(\?=\\\/\|\$\)$/, '').replace(/\\\/\?\$$/, '').replace(/\\\//g, '/');
}

const toOpenApiPath = (p) => p.replace(/:(\w+)\??/g, '{$1}').replace(/(.)\/$/, '$1');
const pathParams = (p) => [...p.matchAll(/:(\w+)(\?)?/g)].map((m) => ({ name: m[1], optional: !!m[2] }));

function jsonSchema(schema, io = 'input') {
  try {
    const s = z.toJSONSchema(schema, { io, unrepresentable: 'any' });
    delete s.$schema;
    return s;
  } catch {
    return {};
  }
}

/** Walk a router: [{ method, path, schemas, permissions[], authenticated }]. */
function collect(router, prefix, state, out) {
  let { authenticated, permissions } = state;
  for (const layer of router.stack ?? []) {
    if (layer.route) {
      const handles = layer.route.stack.map((l) => l.handle);
      const schemas = Object.assign({}, ...handles.filter((h) => h.schemas).map((h) => h.schemas));
      const perms = [...permissions, ...handles.flatMap((h) => h.permissions ?? [])];
      for (const method of Object.keys(layer.route.methods).filter((m) => m !== '_all')) {
        out.push({ method, path: prefix + layer.route.path, schemas, permissions: perms, authenticated });
      }
    } else if (layer.handle?.stack) {
      collect(layer.handle, prefix + mountPath(layer), { authenticated, permissions }, out);
    } else if (layer.handle?.isAuthenticate) {
      authenticated = true;
    } else if (layer.handle?.permissions && mountPath(layer) === '') {
      permissions = [...permissions, ...layer.handle.permissions];
    }
  }
  return out;
}

export function buildOpenApi(v1Router, { version = '1' } = {}) {
  const routes = collect(v1Router, '', { authenticated: false, permissions: [] }, []);
  const paths = {};
  for (const r of routes) {
    const key = toOpenApiPath(`/api/v1${r.path}`);
    const tag = r.path.split('/')[1] || 'general';
    const parameters = [];
    const params = r.schemas.params ? jsonSchema(r.schemas.params) : null;
    for (const p of pathParams(r.path)) parameters.push({ name: p.name, in: 'path', required: true, schema: params?.properties?.[p.name] ?? { type: 'string' } });
    if (r.schemas.query) {
      const q = jsonSchema(r.schemas.query);
      for (const [name, schema] of Object.entries(q.properties ?? {})) parameters.push({ name, in: 'query', required: (q.required ?? []).includes(name) && schema.default === undefined, schema });
    }
    const op = {
      tags: [tag],
      operationId: `${r.method}_${r.path.replace(/[/:?{}-]+/g, '_').replace(/^_|_$/g, '')}`,
      ...(r.permissions.length && { description: `Needs permission: ${[...new Set(r.permissions)].join(' or ')}`, 'x-permissions': [...new Set(r.permissions)] }),
      ...(parameters.length && { parameters }),
      ...(r.schemas.body && { requestBody: { required: true, content: { 'application/json': { schema: jsonSchema(r.schemas.body) } } } }),
      ...(r.authenticated && { security: [{ bearer: [] }] }),
      responses: {
        200: { description: 'OK: `{ data, meta? }`' },
        ...(r.method === 'post' && { 201: { description: 'Created: `{ data }`' } }),
        ...(r.schemas.body || r.schemas.query || r.schemas.params ? { 422: { $ref: '#/components/responses/Invalid' } } : {}),
        ...(r.authenticated && { 401: { $ref: '#/components/responses/Unauthorized' } }),
        ...(r.permissions.length && { 403: { $ref: '#/components/responses/Forbidden' } }),
      },
    };
    (paths[key] ??= {})[r.method] = op;
  }
  const error = { type: 'object', properties: { error: { type: 'object', properties: { code: { type: 'string' }, message: { type: 'string' }, details: {} }, required: ['code', 'message'] } } };
  return {
    openapi: '3.1.0',
    info: {
      title: `${PRODUCT.name} API`,
      version,
      description: 'Every request but sign-in needs `Authorization: Bearer <token>` from POST /api/v1/auth/login. Money is in minor units (pesewas). Saves may carry an `Idempotency-Key` header so a retry is done once.',
    },
    servers: [{ url: '/' }],
    components: {
      securitySchemes: { bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
      schemas: { Error: error },
      responses: {
        Invalid: { description: 'Validation failed', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        Unauthorized: { description: 'Not signed in, or the session ended', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
        Forbidden: { description: 'The role lacks the permission', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } },
      },
    },
    paths,
    'x-route-count': routes.length,
  };
}
