/** Broadcast SMS: one message to customers and staff, with a live count, a confirmation and the sent list. */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });
const stamp = Date.now().toString().slice(-5);

test('an administrator broadcasts a notice to customers and staff', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('link', { name: 'Broadcast SMS' }).click();
  await expect(page.getByRole('heading', { name: 'Broadcast SMS' })).toBeVisible();

  await page.getByLabel('Message', { exact: true }).fill(`Dear , our offices close at noon on Friday ${stamp}.`);
  await page.getByRole('button', { name: /\{name\}/ }).click();
  await expect(page.getByLabel('Message', { exact: true })).toHaveValue(new RegExp(`Friday ${stamp}\\. \\{name\\}$`));
  await page.getByLabel('Message', { exact: true }).fill(`Dear {name}, our offices close at noon on Friday ${stamp}.`);
  await expect(page.getByText('How it will look (for you)')).toBeVisible();
  await expect(page.getByText(/^Dear \w+, our offices close/)).toBeVisible();

  // Customers are chosen by default; add staff (all roles), then narrow to cashiers.
  await page.getByRole('checkbox', { name: 'Staff' }).check();
  await page.getByRole('button', { name: 'Cashier', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Cashier', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const send = page.getByRole('button', { name: /^Send to \d[\d,]* (person|people)$/ });
  await expect(send).toBeEnabled({ timeout: 10_000 });
  await shot(page, 'b1-broadcast');

  // The ¢ sign makes it Unicode: warned.
  await page.getByLabel('Message', { exact: true }).fill(`Dear {name}, pay GH¢50 by Friday ${stamp}.`);
  await expect(page.getByText(/special character/)).toBeVisible();
  await page.getByLabel('Message', { exact: true }).fill(`Dear {name}, our offices close at noon on Friday ${stamp}.`);
  await expect(page.getByText(/special character/)).toHaveCount(0);
  await expect(send).toBeEnabled();

  await send.click();
  const dlg = page.getByRole('dialog', { name: 'Send this broadcast?' });
  await expect(dlg.getByText(/charged by the SMS provider/)).toBeVisible();
  await dlg.getByRole('button', { name: 'Send now' }).click();
  await expect(page.getByText(/^Sending to \d/)).toBeVisible();
  const row = page.getByRole('row', { name: new RegExp(`Friday ${stamp}`) });
  await expect(row).toBeVisible();
  await shot(page, 'b2-broadcast-sent');

  // Its messages are in the outbox.
  await row.getByRole('link', { name: 'Messages' }).click();
  await expect(page.getByText(new RegExp(`our offices close at noon on Friday ${stamp}`)).first()).toBeVisible();
});

test('one customer, by typing their mobile number', async ({ page, request }) => {
  const t = (await (await request.post('/api/v1/auth/login', { data: { username: 'admin@microcredit.local', password: 'Admin@12345' } })).json()).data.token;
  const list = (await (await request.get('/api/v1/customers?limit=50', { headers: { Authorization: `Bearer ${t}` } })).json()).data;
  const c = list.find((x) => /^0\d{9}$/.test(String(x.phone).replace(/\D/g, '')) && !x.smsOptOut);
  const d = String(c.phone).replace(/\D/g, '');
  const typed = `+233 ${d.slice(1, 3)} ${d.slice(3, 6)} ${d.slice(6)}`;

  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('link', { name: 'Broadcast SMS' }).click();

  await page.getByLabel('Message', { exact: true }).fill(`Dear {name}, please call the office today ${stamp}.`);
  await page.getByRole('radio', { name: 'One customer' }).click();
  await expect(page.getByText("Type the customer's mobile number.")).toBeVisible();
  await page.getByLabel("Customer's mobile number").fill('0209');
  await expect(page.getByRole('button', { name: /^Send to/ })).toBeDisabled();
  await page.getByLabel("Customer's mobile number").fill(typed);
  await expect(page.getByTestId('match')).toContainText(c.firstName, { timeout: 10_000 });
  const send = page.getByRole('button', { name: new RegExp(`^Send to ${c.firstName}`) });
  await expect(send).toBeEnabled();
  await shot(page, 'b3-one-customer');

  await send.click();
  const dlg = page.getByRole('dialog', { name: 'Send this message?' });
  await expect(dlg.getByText(c.firstName)).toBeVisible();
  await dlg.getByRole('button', { name: 'Send now' }).click();
  await expect(page.getByText(/^Sending to 1 person/)).toBeVisible();
  const row = page.getByRole('row', { name: new RegExp(`call the office today ${stamp}`) });
  await expect(row).toContainText(`one customer: 0${d.slice(1)}`);
});
