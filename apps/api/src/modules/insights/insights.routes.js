import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { AppError } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import logger from '../../lib/logger.js';
import { ask, assertCanAsk, deleteConversation, getConversation, listConversations, usageStatus } from './insights.service.js';

const router = Router();
const idParam = z.object({ id: z.coerce.number().int().positive() });

router.use(requirePermission('insights.ask'));

router.get('/status', asyncHandler(async (req, res) => ok(res, await usageStatus(req.user))));
router.get('/conversations', asyncHandler(async (req, res) => ok(res, await listConversations(req.user))));
router.get('/conversations/:id', validate({ params: idParam }), asyncHandler(async (req, res) => ok(res, await getConversation(req.user, req.params.id))));
router.delete(
  '/conversations/:id',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    await deleteConversation(req.user, req.params.id);
    ok(res, { deleted: true });
  }),
);

/**
 * Ask a question. The answer streams back as Server-Sent Events (one JSON object per `data:` line):
 * status / text / visual events while it works, then `done` (or `error`).
 */
router.post(
  '/ask',
  validate({ body: z.object({ question: z.string().trim().min(2).max(2000), conversationId: z.number().int().positive().optional() }) }),
  asyncHandler(async (req, res) => {
    await assertCanAsk(req.user); // limits are reported as a normal JSON error, before streaming starts
    const { question, conversationId } = req.body;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Encoding': 'identity', // stops proxies compressing (and so buffering) the stream
      'X-Accel-Buffering': 'no',
      Connection: 'keep-alive',
    });
    res.flushHeaders();
    const send = (event) => res.write(`data: ${JSON.stringify(event)}\n\n`);
    const ac = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) ac.abort(); // browser closed the page or pressed Stop
    });
    const ping = setInterval(() => res.write(': ping\n\n'), 15_000);
    try {
      const result = await ask(req.user, { question, conversationId }, send, { signal: ac.signal });
      await audit(req, 'insights.ask', 'AiConversation', result.conversationId, { question: question.slice(0, 500) });
    } catch (err) {
      if (!ac.signal.aborted) {
        if (!(err instanceof AppError)) logger.error({ err }, 'insights question failed');
        send({ type: 'error', message: err instanceof AppError ? err.message : 'Something went wrong. Please try again.' });
      }
    } finally {
      clearInterval(ping);
      res.end();
    }
  }),
);

export default router;
