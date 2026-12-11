/**
 * Sikaba, the guide: opens from the top bar on any screen, suggests questions for that screen, streams the answer
 * with links into the manual, keeps the conversation, stops and starts over. The AI's reply is scripted here (the
 * request still goes out with the screen and the whole conversation), so the test costs nothing.
 */
import { expect, test } from '@playwright/test';

async function login(page, email, password) {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
}

const sse = (...events) => events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('');

test('Sikaba answers from the manual for the screen in view', async ({ page }) => {
  const asked = [];
  await page.route('**/api/v1/sikaba/ask', async (route) => {
    const body = route.request().postDataJSON();
    asked.push(body);
    const reply = asked.length === 1
      ? 'Open **Loans → New loan**, choose the customer and the product, then **Submit**. See [New loan application](help:new-loan).'
      : 'PAR (portfolio at risk) is the share of money lent that is overdue.';
    await route.fulfill({ status: 200, headers: { 'Content-Type': 'text/event-stream' }, body: sse({ type: 'text', delta: reply.slice(0, 20) }, { type: 'text', delta: reply.slice(20) }, { type: 'done', chapter: { slug: 'loans', title: 'Loans' } }) });
  });

  await login(page, 'admin@microcredit.local', 'Admin@12345');
  await page.goto('/loans');
  await page.getByRole('button', { name: 'Sikaba', exact: true }).click();
  const panel = page.getByRole('dialog', { name: /Sikaba/ });
  await expect(panel).toBeVisible();
  // Suggestions for this screen.
  await expect(panel.getByRole('button', { name: 'How does the Loans screen work?' })).toBeVisible();

  await panel.getByLabel('Your question for Sikaba').fill('How do I apply for a loan?');
  await panel.getByLabel('Your question for Sikaba').press('Enter');
  await expect(panel.getByText('choose the customer and the product')).toBeVisible();
  // Each message shows when it was sent (today: just the time).
  await expect(panel.locator('time').first()).toHaveText(/^\d{2}:\d{2}$/);
  expect(asked[0].conversationKey).toMatch(/^[0-9a-f-]{36}$/);
  expect(asked[0].turns).toEqual([{ role: 'user', content: 'How do I apply for a loan?' }]);
  expect(asked[0].screen).toBe('/loans');

  // A follow-up carries the conversation.
  await panel.getByLabel('Your question for Sikaba').fill('And what is PAR?');
  await panel.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(panel.getByText('PAR (portfolio at risk)')).toBeVisible();
  expect(asked[1].turns.map((t) => t.role)).toEqual(['user', 'assistant', 'user']);
  expect(asked[1].turns[1].content).toContain('New loan application');
  expect(asked[1].conversationKey).toBe(asked[0].conversationKey); // the same conversation

  // Its links open the manual; the conversation is still there afterwards.
  await panel.getByRole('link', { name: 'New loan application' }).click();
  await expect(page).toHaveURL(/\/help\/new-loan$/);
  await expect(page.getByRole('heading', { level: 1, name: 'New loan application' })).toBeVisible();
  if (!(await panel.isVisible())) await page.getByRole('button', { name: 'Sikaba', exact: true }).click();
  await expect(page.getByRole('dialog', { name: /Sikaba/ }).getByText('PAR (portfolio at risk)')).toBeVisible();

  // Start over.
  await page.getByRole('dialog', { name: /Sikaba/ }).getByRole('button', { name: 'New conversation' }).click();
  await expect(page.getByRole('dialog', { name: /Sikaba/ }).getByText(/I'm Sikaba/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: /Sikaba/ })).toHaveCount(0);
});

test('Sikaba shows a limit or error message plainly', async ({ page }) => {
  await page.route('**/api/v1/sikaba/ask', (route) => route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ success: false, error: { code: 'AI_DAILY_LIMIT', message: 'You have asked Sikaba 60 questions today, the daily limit.' } }) }));
  await login(page, 'kofi@microcredit.local', 'Passw0rd!');
  await page.getByRole('button', { name: 'Sikaba', exact: true }).click();
  const panel = page.getByRole('dialog', { name: /Sikaba/ });
  await panel.getByRole('button', { name: 'How do I record a loan repayment?' }).click();
  await expect(panel.getByText(/the daily limit/)).toBeVisible();
});

test('the floating button opens Sikaba too, and closes out of the way', async ({ page }) => {
  await login(page, 'kofi@microcredit.local', 'Passw0rd!');
  const floating = page.getByRole('button', { name: 'Ask Sikaba' });
  await expect(floating).toBeVisible();
  const box = await floating.boundingBox();
  const vp = page.viewportSize();
  expect(box.x + box.width).toBeGreaterThan(vp.width - 80); // bottom right
  expect(box.y + box.height).toBeGreaterThan(vp.height - 120);
  await floating.click();
  await expect(page.getByRole('dialog', { name: /Sikaba/ })).toBeVisible();
  await expect(floating).toHaveCount(0); // hidden while the panel is open
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Ask Sikaba' })).toBeVisible();
});

test('administrators read the chat history; others have no such screen', async ({ page }) => {
  const key = '3f8a1c2e-7b4d-4e9a-9c1f-2a6b8d0e4f13';
  await page.route('**/api/v1/sikaba/history?**', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, data: [{ key, user: { id: 3, name: 'Kofi Mensah', email: 'kofi@microcredit.local' }, startedAt: '2026-12-11T09:15:00Z', lastAt: '2026-12-11T09:20:00Z', questions: 2, firstQuestion: 'How do I record a repayment?', screen: '/collections' }], meta: { page: 1, pageSize: 25, total: 1, totalPages: 1 } }) }));
  await page.route(`**/api/v1/sikaba/history/${key}`, (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ success: true, data: { key, user: { id: 3, name: 'Kofi Mensah', email: 'kofi@microcredit.local' }, messages: [
    { id: 1, question: 'How do I record a repayment?', answer: 'Open **Loan repayment**.', screen: '/collections', status: 'ok', askedAt: '2026-12-11T09:15:00Z', answeredAt: '2026-12-11T09:15:04Z' },
    { id: 2, question: 'And print the receipt?', answer: null, screen: '/loan-repayment', status: 'stopped', askedAt: '2026-12-11T09:20:00Z', answeredAt: '2026-12-11T09:20:01Z' },
  ] } }) }));
  await login(page, 'admin@microcredit.local', 'Admin@12345');
  await page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Sikaba chat history' }).click();
  await expect(page.getByRole('heading', { name: 'Sikaba chat history' })).toBeVisible();
  await page.locator('tbody').getByText('How do I record a repayment?').click();
  await expect(page.getByRole('heading', { name: 'Conversation with Kofi Mensah' })).toBeVisible();
  await expect(page.getByText('Stopped by the user')).toBeVisible();
  await expect(page.getByText(/11th Dec\. 26, 09:15/).first()).toBeVisible();

  await login(page, 'kofi@microcredit.local', 'Passw0rd!');
  await expect(page.getByRole('navigation', { name: 'Main menu' }).getByRole('link', { name: 'Sikaba chat history' })).toHaveCount(0);
});
