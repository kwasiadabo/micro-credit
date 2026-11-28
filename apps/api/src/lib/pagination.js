import { z } from 'zod';

export const pageQuery = {
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(25),
  q: z.string().trim().max(100).optional(),
};

export const pageOpts = ({ page, pageSize }) => ({ limit: pageSize, offset: (page - 1) * pageSize });
export const pageMeta = ({ page, pageSize }, total) => ({ page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) });
