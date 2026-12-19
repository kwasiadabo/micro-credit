/**
 * Sikaba, the guide to using SikaDesk: answers from the built-in manual (the whole manual, cached), fitted to the
 * asker's role and screen, for every signed-in user; usage recorded apart from Ask SikaDesk, with its own daily limit.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { api, as, login } from './helpers.js';
import { _setClientForTests } from '../src/modules/insights/insights.service.js';
import { AiUsage, AuditLog } from '../src/models/index.js';
import { chapterForPath, chapters, manualText } from '../src/modules/sikaba/manual.js';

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
          const msg = { id: `msg_${calls.length}`, type: 'message', role: 'assistant', model: params.model, usage: { input_tokens: 300, output_tokens: 120, cache_read_input_tokens: 50000, cache_creation_input_tokens: 0 }, ...next(params) };
          const listeners = [];
          return {
            on(event, cb) { if (event === 'text') listeners.push(cb); return this; },
            async finalMessage() { for (const b of msg.content) if (b.type === 'text') listeners.forEach((cb) => cb(b.text)); return msg; },
          };
        },
      },
    },
  };
}
const answer = (text, stop_reason = 'end_turn') => () => ({ stop_reason, content: [{ type: 'text', text }] });

async function ask(who, body) {
  const res = await api().post('/api/v1/sikaba/ask').set('Authorization', who.token).send(body).buffer(true)
    .parse((r, cb) => { let d = ''; r.on('data', (c) => (d += c)); r.on('end', () => cb(null, d)); });
  const events = res.status === 200 ? String(res.body).split('\n\n').filter((l) => l.startsWith('data: ')).map((l) => JSON.parse(l.slice(6))) : [];
  return { res, events, text: events.filter((e) => e.type === 'text').map((e) => e.delta).join(''), done: events.find((e) => e.type === 'done'), error: events.find((e) => e.type === 'error') };
}

let admin;
let officer;
beforeAll(async () => {
  admin = as(await login('admin@microcredit.local', 'Admin@12345'));
  const branchId = (await admin.get('/branches')).body.data[0].id;
  await admin.post('/users', { mustChangePassword: false, name: 'Sikaba Officer', email: 'sikaba.off@test.local', role: 'LOAN_OFFICER', branchId, password: 'Sikaba-pass-2026' });
  officer = as(await login('sikaba.off@test.local', 'Sikaba-pass-2026'));
  await admin.put('/ops/settings', { sikaba: { enabled: true } }); // off until an administrator switches it on
});
afterAll(() => _setClientForTests(undefined));

describe('Sikaba', () => {
  it('is off until someone with Operations settings switches it on', async () => {
    const { DEFAULT_OPS_SETTINGS } = await import('@mc/shared');
    expect(DEFAULT_OPS_SETTINGS.sikaba).toEqual({ enabled: false });
    expect((await admin.put('/ops/settings', { sikaba: { enabled: false } })).status).toBe(200);
    const off = await officer.post('/sikaba/ask', { turns: [{ role: 'user', content: 'How do I take a repayment?' }] });
    expect(off.status).toBe(403);
    expect(off.body.error.message).toMatch(/Sikaba is switched off/);
    expect((await officer.put('/ops/settings', { sikaba: { enabled: true } })).status).toBe(403);
    expect((await admin.put('/ops/settings', { sikaba: { enabled: true } })).body.data.sikaba).toEqual({ enabled: true });
  });

  it('gives each role only the chapters for its screens, its own guide and the chapters for everyone', async () => {
    const { chaptersFor } = await import('../src/modules/sikaba/manual.js');
    const { defaultPermissions } = await import('@mc/shared');
    const slugs = (role) => chaptersFor({ role, permissions: defaultPermissions(role) }).map((c) => c.slug);
    const officer = slugs('LOAN_OFFICER');
    expect(officer).toEqual(expect.arrayContaining(['welcome', 'glossary', 'sikaba', 'loans', 'new-loan', 'guide-loan-officer', 'loan-repayment']));
    expect(officer).not.toEqual(expect.arrayContaining(['payroll']));
    expect(officer.filter((s) => s.startsWith('guide-'))).toEqual(['guide-loan-officer']);
    const accountant = slugs('ACCOUNTANT');
    expect(accountant).toEqual(expect.arrayContaining(['vouchers-journals', 'month-end', 'guide-accountant']));
    expect(accountant).not.toContain('new-loan');
    expect(slugs('ADMIN').length).toBe(chapters().length); // administrators manage everything, including every role guide
    // A custom role with only Reports gets the report screens and the general chapters, and no role guide.
    const custom = chaptersFor({ role: 'COLLECTIONS_CLERK', permissions: ['reports.view'] }).map((c) => c.slug);
    expect(custom).toEqual(expect.arrayContaining(['collections', 'arrears', 'reports', 'rules']));
    expect(custom.some((s) => s.startsWith('guide-'))).toBe(false);
    expect(custom).not.toContain('loan-repayment');
  });

  it("doesn't point to the chapter of a screen the person can't open", async () => {
    const fake = fakeClient([answer('That is not part of your role.')]);
    _setClientForTests(fake);
    const r = await ask(officer, { turns: [{ role: 'user', content: 'How do I add a user?' }], screen: '/admin/users' });
    expect(r.done.chapter).toBeNull();
    const context = fake.calls[0].messages.at(-1).content[0].text;
    expect(context).not.toContain('help:users');
    expect(fake.calls[0].system[0].text).toContain("isn't part of their role");
  });

  it('reads every chapter of the manual and finds the chapter for a screen', () => {
    expect(chapters().length).toBeGreaterThan(60);
    const text = manualText();
    expect(text).toContain('<chapter slug="loans" title="Loans"');
    expect(text).toContain('<chapter slug="loan-page"');
    expect(chapterForPath('/loans/42').slug).toBe('loan-page');
    expect(chapterForPath('/loans').slug).toBe('loans');
    expect(chapterForPath('/nowhere/at/all')).toBeNull();
  });

  it('answers a loan officer from the manual, fitted to their role and screen', async () => {
    const fake = fakeClient([answer('Open **Loans → New loan** and pick the customer. See [New loan application](help:new-loan).')]);
    _setClientForTests(fake);
    const r = await ask(officer, { turns: [{ role: 'user', content: 'How do I apply for a loan for a customer?' }], screen: '/loans' });
    expect(r.res.status).toBe(200);
    expect(r.error).toBeUndefined();
    expect(r.text).toContain('New loan');
    expect(r.done.chapter).toEqual({ slug: 'loans', title: 'Loans' });

    const call = fake.calls[0];
    // The whole manual is in the system prompt, cached for an hour; the conversation is cached too.
    expect(call.system[0].text).toContain('You are Sikaba');
    expect(call.system[0].text).toContain('<chapter slug="new-loan"');
    // Only this role's chapters: the loan officer's guide and its screens, not payroll, users or other roles' guides.
    expect(call.system[0].text).toContain('<chapter slug="guide-loan-officer"');
    for (const hidden of ['payroll', 'users', 'company-settings', 'vouchers-journals', 'guide-accountant', 'guide-cashier', 'loan-corrections', 'approvals']) {
      expect(call.system[0].text).not.toContain(`<chapter slug="${hidden}"`);
    }
    expect(call.system[0].cache_control).toEqual({ type: 'ephemeral', ttl: '1h' });
    expect(call.cache_control).toEqual({ type: 'ephemeral' });
    expect(call.fallbacks).toBe('default');
    // Who is asking and where: their role, reach and what they may do; the screen and its chapter.
    const context = call.messages.at(-1).content[0].text;
    expect(context).toContain('Sikaba Officer');
    expect(context).toContain('their own customers and loans only');
    expect(context).toContain('Apply for loans');
    expect(context).not.toContain('Approve or reject loans');
    expect(context).toContain('help:loans');
    expect(call.messages.at(-1).content[1].text).toBe('How do I apply for a loan for a customer?');

    const used = await AiUsage.findOne({ where: { feature: 'sikaba' }, order: [['id', 'DESC']] });
    expect(used.status).toBe('ok');
    expect(used.costMicroUsd).toBeGreaterThan(0);
    expect(await AuditLog.count({ where: { action: 'sikaba.ask' } })).toBeGreaterThan(0);
  });

  it('keeps the conversation: earlier turns go back with the next question', async () => {
    const fake = fakeClient([answer('PAR means portfolio at risk.')]);
    _setClientForTests(fake);
    const turns = [
      { role: 'user', content: 'What is on the dashboard?' },
      { role: 'assistant', content: 'The portfolio, PAR, collections…' },
      { role: 'user', content: 'What does PAR mean?' },
    ];
    const r = await ask(admin, { turns, screen: '/' });
    expect(r.text).toBe('PAR means portfolio at risk.');
    const msgs = fake.calls[0].messages;
    expect(msgs.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(msgs[1].content).toBe('The portfolio, PAR, collections…');
    expect(msgs[2].content[0].text).toContain('They also have Ask SikaDesk'); // an administrator can ask about figures there
  });

  it('refuses gracefully and checks what it is sent', async () => {
    _setClientForTests(fakeClient([() => ({ stop_reason: 'refusal', content: [] })]));
    const r = await ask(officer, { turns: [{ role: 'user', content: 'Something unrelated' }] });
    expect(r.text).toMatch(/can't help with that/);
    expect((await AiUsage.findOne({ where: { feature: 'sikaba' }, order: [['id', 'DESC']] })).status).toBe('refused');

    expect((await ask(officer, { turns: [{ role: 'assistant', content: 'Hi' }] })).res.status).toBe(422); // must start and end with a question
    expect((await ask(officer, { turns: [{ role: 'user', content: 'x'.repeat(2001) }] })).res.status).toBe(422);
    expect((await ask(officer, { turns: [{ role: 'user', content: 'Where?' }], screen: 'javascript:alert(1)' })).res.status).toBe(422);
    expect((await api().post('/api/v1/sikaba/ask').send({ turns: [{ role: 'user', content: 'Hi' }] })).status).toBe(401);
  });

  it('has its own daily limit, apart from Ask SikaDesk', async () => {
    const s = (await officer.get('/sikaba/status')).body.data;
    expect(s).toMatchObject({ enabled: true, dailyLimit: expect.any(Number), budgetReached: false });
    expect(s.questionsToday).toBeGreaterThanOrEqual(2);
    // Sikaba's questions don't count against Ask SikaDesk's daily limit.
    const insights = (await admin.get('/insights/status')).body.data;
    const sikabaToday = (await admin.get('/sikaba/status')).body.data.questionsToday;
    expect(sikabaToday).toBeGreaterThanOrEqual(1);
    expect(insights.questionsToday).toBe(await AiUsage.count({ where: { userId: 1, feature: null, createdAt: { [(await import('sequelize')).Op.gte]: new Date(new Date().toISOString().slice(0, 10)) } } }));
  });

  it('keeps every conversation for administrators only, with the times', async () => {
    const key = '3f8a1c2e-7b4d-4e9a-9c1f-2a6b8d0e4f13';
    _setClientForTests(fakeClient([answer('Open **Collections**.'), answer('Tick **Paid in full**.')]));
    await ask(officer, { turns: [{ role: 'user', content: 'Where are today\'s collections?' }], screen: '/', conversationKey: key });
    await ask(officer, { turns: [{ role: 'user', content: 'Where are today\'s collections?' }, { role: 'assistant', content: 'Open **Collections**.' }, { role: 'user', content: 'And who has paid?' }], screen: '/collections', conversationKey: key });

    const list = await admin.get('/sikaba/history');
    expect(list.status).toBe(200);
    const conv = list.body.data.find((c) => c.key === key);
    expect(conv).toMatchObject({ questions: 2, firstQuestion: "Where are today's collections?", user: { name: 'Sikaba Officer' } });
    expect(new Date(conv.startedAt).getTime()).toBeLessThanOrEqual(new Date(conv.lastAt).getTime());
    expect(list.body.meta.total).toBeGreaterThanOrEqual(1);

    const one = (await admin.get(`/sikaba/history/${key}`)).body.data;
    expect(one.messages.map((m) => [m.question, m.answer, m.status, m.screen])).toEqual([
      ["Where are today's collections?", 'Open **Collections**.', 'ok', '/'],
      ['And who has paid?', 'Tick **Paid in full**.', 'ok', '/collections'],
    ]);
    expect(one.messages[0].askedAt).toBeTruthy();
    expect(one.messages[0].answeredAt).toBeTruthy();

    // Filters: by person, by words in a question or answer.
    const mine = (await admin.get(`/sikaba/history?userId=${one.user.id}`)).body.data;
    expect(mine.every((c) => c.user.id === one.user.id)).toBe(true);
    expect((await admin.get('/sikaba/history?q=Paid%20in%20full')).body.data.map((c) => c.key)).toContain(key);
    expect((await admin.get('/sikaba/history?q=zzqqxx')).body.data).toHaveLength(0);

    // Nobody else may read it, not even the person who asked.
    expect((await officer.get('/sikaba/history')).status).toBe(403);
    expect((await officer.get(`/sikaba/history/${key}`)).status).toBe(403);
    // Reading a conversation is itself recorded.
    expect(await AuditLog.count({ where: { action: 'sikaba.history_view' } })).toBeGreaterThan(0);
  });
});
