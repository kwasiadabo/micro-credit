/**
 * "Ask SikaDesk" analytics assistant. Claude is replaced by a scripted fake, so these tests check the app's
 * side of the conversation: streaming, tool execution with the asker's permissions, data trimming,
 * stored conversations, ownership and limits.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AiUsage } from '../src/models/index.js';
import { _setClientForTests } from '../src/modules/insights/insights.service.js';
import { api, as, login } from './helpers.js';

let admin;
let manager;
let officer;
let branchA;
let branchB;

/** Fake Anthropic client: each call to stream() takes the next scripted reply (a function of the request). */
function fakeClient(script) {
  const calls = [];
  return {
    calls,
    beta: {
      messages: {
        stream(params) {
          calls.push(JSON.parse(JSON.stringify(params)));
          const next = script.shift();
          if (!next) throw new Error('fake client: no scripted reply left');
          const msg = { id: `msg_${calls.length}`, type: 'message', role: 'assistant', model: params.model, usage: { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 500, cache_creation_input_tokens: 0 }, ...next(params) };
          const listeners = [];
          return {
            on(event, cb) {
              if (event === 'text') listeners.push(cb);
              return this;
            },
            async finalMessage() {
              for (const b of msg.content) if (b.type === 'text') listeners.forEach((cb) => cb(b.text));
              return msg;
            },
          };
        },
      },
    },
  };
}
const toolUse = (id, name, input) => ({ type: 'tool_use', id, name, input });
const reply = (stop_reason, ...content) => () => ({ stop_reason, content });

/** POST /insights/ask and collect the Server-Sent Events. */
async function ask(who, body) {
  const res = await api()
    .post('/api/v1/insights/ask')
    .set('Authorization', who.token)
    .send(body)
    .buffer(true)
    .parse((r, cb) => {
      let data = '';
      r.on('data', (c) => (data += c));
      r.on('end', () => cb(null, data));
    });
  const events = res.status === 200 ? String(res.body).split('\n\n').filter((l) => l.startsWith('data: ')).map((l) => JSON.parse(l.slice(6))) : [];
  return { res, events, done: events.find((e) => e.type === 'done'), error: events.find((e) => e.type === 'error') };
}
const lastToolResults = (call) => call.messages.at(-1).content.filter((b) => b.type === 'tool_result');

beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  branchA = (await admin.post('/branches', { code: 'AIA', name: 'Insight Alpha' })).body.data;
  branchB = (await admin.post('/branches', { code: 'AIB', name: 'Insight Beta' })).body.data;
  await admin.post('/users', { mustChangePassword: false, name: 'Insight Manager', email: 'ai.mgr@test.local', role: 'BRANCH_MANAGER', branchId: branchA.id, password: 'Insight-pass-2026' });
  await admin.post('/users', { mustChangePassword: false, name: 'Insight Officer', email: 'ai.off@test.local', role: 'LOAN_OFFICER', branchId: branchA.id, password: 'Insight-pass-2026' });
  manager = as(await login('ai.mgr@test.local', 'Insight-pass-2026'));
  officer = as(await login('ai.off@test.local', 'Insight-pass-2026'));
  await admin.put('/ops/settings', { askSikaDesk: { enabled: true } }); // off until an administrator switches it on
});

afterAll(() => _setClientForTests(undefined));

describe('Ask SikaDesk', () => {
  it('is off until someone with Operations settings switches it on', async () => {
    const { DEFAULT_OPS_SETTINGS } = await import('@mc/shared');
    expect(DEFAULT_OPS_SETTINGS.askSikaDesk).toEqual({ enabled: false });
    expect((await admin.put('/ops/settings', { askSikaDesk: { enabled: false } })).status).toBe(200);
    const off = await admin.post('/insights/ask', { question: 'How are we doing?' });
    expect(off.status).toBe(403);
    expect(off.body.error.message).toMatch(/Ask SikaDesk is switched off/);
    expect((await manager.put('/ops/settings', { askSikaDesk: { enabled: true } })).status).toBe(403);
    const on = await admin.put('/ops/settings', { askSikaDesk: { enabled: true } });
    expect(on.body.data.askSikaDesk).toEqual({ enabled: true });
    expect(on.body.data.sikaba).toBeDefined(); // the other switch is left as it was
  });

  it('is for managers and administrators only', async () => {
    expect((await api().get('/api/v1/insights/status')).status).toBe(401);
    expect((await officer.get('/insights/status')).status).toBe(403);
    expect((await officer.post('/insights/ask', { question: 'How are we doing?' })).status).toBe(403);
    const s = await admin.get('/insights/status');
    expect(s.status).toBe(200);
    expect(s.body.data).toMatchObject({ enabled: true, model: 'claude-opus-5-5', dailyLimit: expect.any(Number), monthlyBudgetUsd: expect.any(Number) });
    expect((await manager.get('/insights/status')).body.data.monthlyBudgetUsd).toBeUndefined(); // spend is for administrators
  });

  it('answers by running the reports, streams the answer and stores the conversation', async () => {
    const fake = fakeClient([
      reply('tool_use', toolUse('t1', 'get_reference_data', {}), toolUse('t2', 'run_report', { report: 'par', groupBy: 'branch' }), toolUse('t3', 'get_overview', { period: 'month' })),
      reply('tool_use', toolUse('t4', 'present_metrics', { items: [{ label: 'PAR30', value: 0, format: 'percent' }] })),
      reply('end_turn', { type: 'text', text: 'Portfolio at risk is **0.0%** this month.' }),
    ]);
    _setClientForTests(fake);
    const { res, events, done } = await ask(admin, { question: 'What is our PAR this month?' });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/event-stream/);
    expect(events.filter((e) => e.type === 'status').map((e) => e.text)).toEqual(expect.arrayContaining(['Running “Portfolio at risk (PAR)”', 'Reading the management overview']));
    expect(events.find((e) => e.type === 'visual').visual).toMatchObject({ type: 'metrics', items: [{ label: 'PAR30' }] });
    expect(events.filter((e) => e.type === 'text').map((e) => e.delta).join('')).toContain('0.0%');
    expect(done.turn).toMatchObject({ question: 'What is our PAR this month?', answer: 'Portfolio at risk is **0.0%** this month.', visuals: [{ type: 'metrics' }] });

    // What Claude was sent: the right model and settings, today's date with the question, real report data back.
    const first = fake.calls[0];
    expect(first).toMatchObject({ model: 'claude-opus-5-5', output_config: { effort: 'medium' }, fallbacks: 'default', betas: ['server-side-fallback-2026-07-01'] });
    expect(first.tools.map((t) => t.name)).toEqual(['get_reference_data', 'get_overview', 'run_report', 'get_trend', 'present_chart', 'present_table', 'present_metrics']);
    expect(first.messages[0].content[0].text).toMatch(/^\[Today is \w+ \d{4}-\d{2}-\d{2}\. Asked by a company-wide user\.\]\n\nWhat is our PAR this month\?$/);
    const results = lastToolResults(fake.calls[1]);
    expect(results).toHaveLength(3);
    expect(results.every((r) => !r.is_error)).toBe(true);
    const par = JSON.parse(results[1].content);
    expect(par).toMatchObject({ report: 'par', title: 'Portfolio at risk (PAR)', rowCount: expect.any(Number) });
    expect(par.columns.find((c) => c.key === 'portfolio').type).toBe('GHS'); // money converted from pesewas
    const ref = JSON.parse(results[0].content);
    expect(ref.branches.map((b) => b.name)).toEqual(expect.arrayContaining(['Insight Alpha', 'Insight Beta']));

    // Stored and listed; a follow-up replays the earlier turns unchanged.
    const list = await admin.get('/insights/conversations');
    expect(list.body.data[0]).toMatchObject({ id: done.conversationId, title: 'What is our PAR this month?', questionCount: 1 });
    const follow = fakeClient([reply('end_turn', { type: 'text', text: 'Same as before.' })]);
    _setClientForTests(follow);
    const second = await ask(admin, { question: 'And last month?', conversationId: done.conversationId });
    expect(second.done.conversationId).toBe(done.conversationId);
    expect(follow.calls[0].messages).toHaveLength(7); // q1, 3 assistant turns, 2 tool-result turns, q2
    expect(follow.calls[0].messages[1].content).toEqual(fake.calls[1].messages[1].content);
    const conv = await admin.get(`/insights/conversations/${done.conversationId}`);
    expect(conv.body.data.turns.map((t) => t.question)).toEqual(['What is our PAR this month?', 'And last month?']);
    expect(conv.body.data.messages).toBeUndefined(); // raw model turns stay on the server

    const usage = await AiUsage.findAll({ where: { conversationId: done.conversationId } });
    expect(usage).toHaveLength(2);
    expect(usage[0]).toMatchObject({ status: 'ok', inputTokens: 3000, outputTokens: 600 });
    expect(usage[0].costMicroUsd).toBeGreaterThan(0);
  });

  it('a branch manager only gets their own branch, and cannot open other people\'s conversations', async () => {
    const fake = fakeClient([
      reply('tool_use', toolUse('t1', 'get_reference_data', {}), toolUse('t2', 'run_report', { report: 'officer-portfolio', branchId: branchB.id })),
      reply('end_turn', { type: 'text', text: 'Done.' }),
    ]);
    _setClientForTests(fake);
    const { done } = await ask(manager, { question: 'How is Insight Beta doing?' });
    expect(fake.calls[0].messages[0].content[0].text).toContain('branch manager (Insight Alpha branch only)');
    const [ref, report] = lastToolResults(fake.calls[1]).map((r) => JSON.parse(r.content));
    expect(ref.branches.map((b) => b.name)).toEqual(['Insight Alpha']);
    expect(ref.yourAccess).toBe('branch Insight Alpha only');
    expect(report.rows.every((r) => r.group !== 'Insight Beta')).toBe(true); // asking for another branch's id is ignored by the scope

    const adminConv = (await admin.get('/insights/conversations')).body.data[0].id;
    expect((await manager.get(`/insights/conversations/${adminConv}`)).status).toBe(403);
    expect((await api().delete(`/api/v1/insights/conversations/${adminConv}`).set('Authorization', manager.token)).status).toBe(403);
    expect((await ask(manager, { question: 'Continue', conversationId: adminConv })).error.message).toMatch(/belongs to someone else/);
    expect((await manager.get('/insights/conversations')).body.data.map((c) => c.id)).toEqual([done.conversationId]);
  });

  it('sends bad tool calls back to Claude as errors, never removes data it may not see, and hides private columns', async () => {
    const fake = fakeClient([
      reply(
        'tool_use',
        toolUse('t1', 'run_report', { report: 'payment-schedule', loanId: 1 }), // single-loan reports are not offered
        toolUse('t2', 'get_trend', { measure: 'collections', from: '2026-12-01', to: '2026-01-01', interval: 'month' }),
        toolUse('t3', 'present_chart', { kind: 'bar', title: 'x', unit: 'GHS', categories: ['a', 'b'], series: [{ name: 's', values: [1] }] }),
        toolUse('t4', 'drop_tables', {}),
        toolUse('t5', 'run_report', { report: 'defaulters' }),
      ),
      reply('end_turn', { type: 'text', text: 'Sorry.' }),
    ]);
    _setClientForTests(fake);
    const { events } = await ask(admin, { question: 'Try things' });
    const r = lastToolResults(fake.calls[1]);
    expect(r.slice(0, 4).map((x) => x.is_error)).toEqual([true, true, true, true]);
    expect(r[0].content).toMatch(/Invalid input: report/);
    expect(r[1].content).toMatch(/"from" must be on or before "to"/);
    expect(r[2].content).toMatch(/one value per category/);
    expect(r[3].content).toMatch(/Unknown tool/);
    expect(events.some((e) => e.type === 'visual')).toBe(false);
    const defaulters = JSON.parse(r[4].content);
    expect(defaulters.columns.map((c) => c.key)).not.toEqual(expect.arrayContaining(['phone']));
    expect(defaulters.columns.map((c) => c.key)).not.toContain('guarantor');
  });

  it('stops after too many tool rounds and asks for an answer', async () => {
    const loop = Array.from({ length: 10 }, (_, i) => reply('tool_use', toolUse(`t${i}`, 'get_reference_data', {})));
    const fake = fakeClient([...loop, reply('end_turn', { type: 'text', text: 'Final.' })]);
    _setClientForTests(fake);
    const { done } = await ask(admin, { question: 'Loop forever' });
    expect(done.turn.answer).toBe('Final.');
    expect(fake.calls).toHaveLength(11);
    expect(fake.calls[10].tool_choice).toEqual({ type: 'none' });
    expect(fake.calls[9].tool_choice).toBeUndefined();
  });

  it('handles refusals and validates the question', async () => {
    _setClientForTests(fakeClient([reply('refusal', { type: 'text', text: '' })]));
    const { done } = await ask(admin, { question: 'Something off-topic' });
    expect(done.turn.answer).toMatch(/can't help with that/);
    expect((await admin.post('/insights/ask', { question: ' ' })).status).toBe(422);
    expect((await admin.post('/insights/ask', { question: 'x'.repeat(2001) })).status).toBe(422);
  });

  it('enforces the daily question limit before calling Claude', async () => {
    const mgrId = (await manager.get('/auth/me')).body.data.id;
    await AiUsage.bulkCreate(Array.from({ length: 80 }, () => ({ userId: mgrId, model: 'claude-opus-5-5', status: 'ok' })));
    const fake = fakeClient([]);
    _setClientForTests(fake);
    const res = await manager.post('/insights/ask', { question: 'One more?' });
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('AI_DAILY_LIMIT');
    expect(fake.calls).toHaveLength(0);
    await AiUsage.destroy({ where: { userId: mgrId } });
  });

  it('lets the owner delete a conversation', async () => {
    const id = (await admin.get('/insights/conversations')).body.data[0].id;
    expect((await api().delete(`/api/v1/insights/conversations/${id}`).set('Authorization', admin.token)).status).toBe(200);
    expect((await admin.get(`/insights/conversations/${id}`)).status).toBe(404);
  });
});
