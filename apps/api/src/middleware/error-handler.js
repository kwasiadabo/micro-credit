import { UniqueConstraintError, ValidationError as SequelizeValidationError, ForeignKeyConstraintError } from 'sequelize';
import multer from 'multer';
import { AppError } from '../lib/errors.js';
import env from '../config/env.js';

export function notFoundHandler(req, res) {
  res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: `Route ${req.method} ${req.path} not found` } });
}

export function errorHandler(err, req, res, _next) {
  let status = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'Something went wrong. Please try again.';
  let details;

  if (err instanceof AppError) {
    ({ status, code, message, details } = err);
  } else if (err instanceof UniqueConstraintError) {
    status = 409;
    code = 'DUPLICATE';
    message = 'A record with these details already exists';
  } else if (err instanceof ForeignKeyConstraintError) {
    status = 409;
    code = 'IN_USE';
    message = 'This record is referenced by other records';
  } else if (err instanceof SequelizeValidationError) {
    status = 422;
    code = 'VALIDATION_ERROR';
    message = 'Some fields are invalid';
    details = err.errors.map((e) => ({ field: e.path, message: e.message }));
  } else if (err instanceof RangeError || err instanceof TypeError) {
    // Loan-engine input errors (e.g. bad dates, deductions above principal).
    if (err.stack?.includes('/packages/shared/')) {
      status = 422;
      code = 'INVALID_LOAN_TERMS';
      message = err.message;
    }
  } else if (err instanceof multer.MulterError) {
    // An upload refused while it came in (too large, too many files, an unexpected field).
    status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    code = 'UPLOAD_REFUSED';
    message = err.code === 'LIMIT_FILE_SIZE' ? 'The file is too large' : 'The upload could not be accepted: send one file in the field asked for';
  } else if (err.type === 'entity.parse.failed') {
    status = 400;
    code = 'INVALID_JSON';
    message = 'Request body is not valid JSON';
  }

  if (status >= 500) req.log?.error({ err }, 'unhandled error');
  const body = { success: false, error: { code, message } };
  if (details) body.error.details = details;
  if (!env.isProd && status >= 500) body.error.debug = err.message;
  res.status(status).json(body);
}
