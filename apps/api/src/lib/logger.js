import pino from 'pino';

const level = process.env.LOG_LEVEL || (process.env.NODE_ENV === 'test' || process.env.VITEST ? 'silent' : 'info');
const pretty = process.env.NODE_ENV === 'development' && !process.env.VITEST;
// Never write credentials or session tokens to logs.
const redact = { paths: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]', '*.password', '*.passwordHash', '*.newPassword', '*.currentPassword', '*.token'], censor: '[redacted]' };
export default pino({ level, redact, ...(pretty ? { transport: { target: 'pino-pretty', options: { colorize: true } } } : {}) });
