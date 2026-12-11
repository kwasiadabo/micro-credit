/**
 * Sikaba, the guide to using SikaDesk, for every signed-in user. The answer streams back as Server-Sent Events
 * (one JSON object per `data:` line): text events while it writes, then `done` (or `error`).
 */
import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../../middleware/validate.js';
import { asyncHandler, ok } from '../../lib/response.js';
import { AppError } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import logger from '../../lib/logger.js';
import { MAX_TURNS, askSikaba, assertCanAskSikaba, sikabaStatus } from './sikaba.service.js';

const router = Router();

router.get('/status', asyncHandler(async (req, res) => ok(res, await sikabaStatus(req.user))));

const turn = z.object({ role: z.enum(['user', 'assistant']), content: z.string().trim().min(1).max(8000) });
router.post(
  '/ask',
  validate({
    body: z.object({
      // The conversation so far (kept in the browser), ending with the new question.
      turns: z.array(turn).min(1).max(MAX_TURNS * 2)
        .refine((t) => t.at(-1).role === 'user' && t.at(-1).content.length <= 2000, 'End with your question (up to 2,000 characters)')
        .refine((t) => t[0].role === 'user', 'Start with a question'),
      screen: z.string().max(300).regex(/^\/[^\s]*$/).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    await assertCanAskSikaba(req.user); // limits come back as a normal JSON error, before the stream starts
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Encoding': 'identity',
      'X-Accel-Buffering': 'no',
      Connection: 'keep-alive',
    });
    res.flushHeaders();
    const send = (event) => res.write(`data: ${JSON.stringify(event)}\n\n`);
    const ac = new AbortController();
    res.on('close', () => { if (!res.writableFinished) ac.abort(); });
    const ping = setInterval(() => res.write(': ping\n\n'), 15_000);
    try {
      await askSikaba(req.user, req.body, send, { signal: ac.signal });
      await audit(req, 'sikaba.ask', 'Sikaba', null, { question: req.body.turns.at(-1).content.slice(0, 300), screen: req.body.screen ?? null });
    } catch (err) {
      if (!ac.signal.aborted) {
        if (!(err instanceof AppError)) logger.error({ err }, 'Sikaba question failed');
        send({ type: 'error', message: err instanceof AppError ? err.message : 'Something went wrong. Please try again.' });
      }
    } finally {
      clearInterval(ping);
      res.end();
    }
  }),
);

export default router;
