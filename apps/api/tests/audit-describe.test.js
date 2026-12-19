/** Audit log in plain words: each entry says who did what, to which record, with readable details. */
import { describe, expect, it } from 'vitest';
import { describeEntries } from '../src/modules/audit/describe.js';
import { as, login } from './helpers.js';

describe('audit log in plain words', () => {
  it('says who did what to which record, groups activities and finds them by person, activity and words', async () => {
    const token = await login('admin@microcredit.local', 'Admin@12345');
    const name = `Plain Words ${Date.now().toString(36).slice(-5)}`;
    const r = await as(token).post('/branches', { code: `PW${Date.now().toString(36).slice(-4).toUpperCase()}`, name });
    expect(r.status, JSON.stringify(r.body)).toBe(201);

    const entry = (await as(token).get(`/audit?entityType=Branch&entityId=${r.body.data.id}`)).body.data[0];
    expect(entry.summary).toBe(`${entry.who} (${entry.whoRole}) added the branch ${name}`);
    expect(entry).toMatchObject({ category: 'setup', categoryLabel: 'Settings and set-up' });
    expect(entry.lines).toContainEqual(['Name', name]);

    const filters = (await as(token).get('/audit/filters')).body.data;
    expect(filters.categories.map((c) => c.value)).toEqual(expect.arrayContaining(['signin', 'loans', 'money', 'setup']));
    expect(filters.people.some((p) => p.value === entry.userId)).toBe(true);

    const setup = (await as(token).get(`/audit?category=setup&userId=${entry.userId}&q=${encodeURIComponent(name)}`)).body;
    expect(setup.data.map((e) => e.id)).toContain(entry.id);
    expect(setup.data.every((e) => e.category === 'setup' && e.userId === entry.userId)).toBe(true);
    const signins = (await as(token).get(`/audit?category=signin&q=${encodeURIComponent(name)}`)).body;
    expect(signins.data.map((e) => e.id)).not.toContain(entry.id);

    expect((await as(token).get('/audit?category=nonsense')).status).toBe(422);
  });

  it('shows money in cedis, dates as days, hides ids and fingerprints, and keeps changes as before → after', async () => {
    const [e] = await describeEntries([{
      id: 1, action: 'loan.terms_accept', entityType: 'Loan', entityId: '999999999', userId: null,
      details: { method: 'SIGNED', acceptedDate: '2026-12-18', byId: 4, agreementSha256: 'abc', keyFactsDocId: 7, amount: 35000, changes: { scope: { from: 'BRANCH', to: 'COMPANY' } } },
    }]);
    expect(e.summary).toBe('SikaDesk recorded that the customer accepted the terms of loan #999999999');
    expect(e.category).toBe('loans');
    expect(e.lines).toEqual([
      ['How accepted', 'signed'],
      ['Accepted on', '18th Dec. 26'],
      ['Amount', 'GH₵350.00'],
      ['Reach', 'their branch → whole company'],
    ]);
  });
});
