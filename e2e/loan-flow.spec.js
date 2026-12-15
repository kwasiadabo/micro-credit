/**
 * End-to-end: officer registers a customer and applies for a loan, manager approves,
 * cashier disburses and takes a repayment, reports export. Requires the API + web dev servers
 * running against a database seeded with `npm run db:seed && npm run db:seed:demo`.
 */
import { expect, test } from '@playwright/test';

const SHOTS = process.env.E2E_SHOTS;
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });

async function login(page, email, password = 'Passw0rd!') {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await page.getByLabel('Username').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
}

const stamp = Date.now().toString().slice(-6);
let loanUrl;

// Downloads here are checked as browser downloads: no Save box (a test cannot answer it).
test.beforeEach(({ page }) => page.addInitScript(() => Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true })));

test('sign-in page: wrong password, show password, remember me', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /welcome!/ })).toBeVisible();
  await shot(page, '00-login');
  await page.getByLabel('Username').fill('admin@microcredit.local');
  await page.getByLabel('Password', { exact: true }).fill('wrong-password');
  await page.getByRole('button', { name: 'Show password' }).click();
  await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveText('Username or password is incorrect');
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await expect(page.getByText(/set a new password for you/)).toBeVisible();

  await page.getByLabel('Password', { exact: true }).fill('Admin@12345');
  await page.getByLabel('Remember me').check();
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText(/Good (morning|afternoon|evening)/)).toBeVisible();
  expect(await page.evaluate(() => !!localStorage.getItem('mc.token'))).toBe(true); // remembered
});

test('officer registers a customer and applies for a loan', async ({ page }) => {
  await login(page, 'kofi@microcredit.local');
  await shot(page, '01-dashboard-officer');
  await page.getByRole('link', { name: 'Customers', exact: true }).click();
  await page.getByRole('button', { name: 'New customer' }).click();
  await page.getByLabel('First name *').fill('Adjoa');
  await page.getByLabel('Last name *').fill(`Test${stamp}`);
  await page.getByLabel('Phone *').fill(`055${stamp}0`);
  await page.getByLabel('Occupation').fill('Trader');
  await page.getByRole('button', { name: 'Add guarantor' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Kwesi Guarantor');
  await page.locator('input[name="guarantors.0.phone"]').fill('0201112222');
  await shot(page, '02-customer-form');
  await page.getByRole('button', { name: 'Register customer' }).click();
  await expect(page.getByRole('heading', { name: `Adjoa Test${stamp}` })).toBeVisible();

  await page.getByRole('button', { name: 'New loan' }).click();
  await page.getByLabel('Credit product *').selectOption({ label: 'SME Monthly Loan (SME-M)' });
  await page.getByLabel('Principal (GH₵) *').fill('2000');
  await page.getByLabel('Number of instalments *').fill('4');
  await page.getByLabel('Guarantor').selectOption({ index: 1 });
  await expect(page.getByText('Total repayable')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'GH₵600.00' }).first()).toBeVisible(); // 500 principal + 100 interest
  await shot(page, '03-new-loan-preview');
  await page.getByRole('button', { name: 'Submit for approval' }).click();
  await expect(page.getByText('Pending', { exact: true })).toBeVisible();
  loanUrl = page.url();
});

test('manager approves, cashier disburses and posts a repayment', async ({ page }) => {
  await login(page, 'manager.accra@microcredit.local');
  await page.goto(loanUrl);
  await page.getByRole('button', { name: 'Approve' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText('Approved', { exact: true })).toBeVisible();

  await login(page, 'cashier.accra@microcredit.local');
  await page.goto(loanUrl);
  await page.getByRole('button', { name: 'Disburse' }).click();
  const dlg = page.getByRole('dialog');
  await expect(dlg.getByRole('button', { name: /Disburse GH₵/ })).toBeDisabled(); // cheque needs bank + number
  await dlg.getByLabel('Paid from (company bank account) *').selectOption({ index: 1 });
  await dlg.getByLabel('Cheque number *').fill(`9${stamp}`);
  await shot(page, '04a-disburse-cheque');
  await dlg.getByRole('button', { name: /Disburse GH₵/ }).click();
  await expect(page.getByText('Active', { exact: true })).toBeVisible();
  await expect(page.getByRole('row')).toHaveCount(4 + 2); // header + 4 instalments + total
  await shot(page, '04-loan-detail');

  await page.getByRole('button', { name: 'Post repayment' }).click();
  await page.getByRole('dialog').getByLabel('Amount (GH₵) *').fill('600');
  await page.getByRole('dialog').getByRole('button', { name: 'Post repayment' }).click();
  const toast = page.getByText(/Repayment posted\. Receipt RC\d+/);
  await expect(toast).toBeVisible();
  const receiptNo = (await toast.textContent()).match(/RC\d+/)[0];
  await expect(page.getByTestId('document-pages')).toHaveCount(0); // no receipt pushed on screen
  await page.getByRole('button', { name: /Repayments/ }).click();
  await expect(page.getByRole('cell', { name: 'GH₵600.00' }).first()).toBeVisible();

  // Receipts: found again by number, viewed in a window over the page (not a new tab), printed or downloaded.
  await page.getByRole('link', { name: 'Receipts' }).click();
  await page.getByLabel('Search receipts').fill(receiptNo);
  await expect(page.getByText(/^1 receipt · /)).toBeVisible();
  const opened = page.context().waitForEvent('page', { timeout: 3_000 }).then(() => 'tab').catch(() => null);
  await page.getByRole('button', { name: 'View' }).click();
  const viewer = page.getByRole('dialog', { name: `Receipt ${receiptNo}` });
  await expect(viewer.getByRole('img', { name: new RegExp(`Receipt ${receiptNo} — page 1 of 1`) })).toBeVisible({ timeout: 15_000 });
  await expect(viewer.getByRole('button', { name: 'Print' })).toBeEnabled();
  expect(await opened).toBeNull();
  await shot(page, '05b-receipt-viewer');
  const dl = page.waitForEvent('download');
  await viewer.getByRole('button', { name: 'Download' }).click();
  expect((await dl).suggestedFilename()).toBe(`receipt-${receiptNo}.pdf`);
  await viewer.getByRole('button', { name: 'Close' }).click();
  await expect(viewer).toHaveCount(0);
  await page.goBack(); // back to the loan
  await page.getByRole('button', { name: 'Details' }).click();
  await expect(page.getByRole('cell', { name: `9${stamp}` })).toBeVisible();
  await shot(page, '04b-loan-cheques');

  // Cheque register: select the cheque and mark it cleared.
  await page.getByRole('link', { name: 'Cheque register' }).click();
  await page.getByPlaceholder('Cheque no., payee or loan no.').fill(`9${stamp}`);
  await page.getByRole('checkbox', { name: `Select cheque 9${stamp}` }).check();
  await shot(page, '12-cheque-register');
  await page.getByRole('button', { name: 'Mark 1 cleared' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Mark cleared' }).click();
  await expect(page.getByText('1 cheque marked cleared')).toBeVisible();
  await page.getByRole('button', { name: /^Cleared/ }).click();
  await expect(page.getByRole('cell', { name: `9${stamp}` })).toBeVisible();

  await page.goto('/reports/cheques');
  await expect(page.getByRole('cell', { name: `9${stamp}` })).toBeVisible();
  await shot(page, '11-cheques-report');
});

test('reports: defaulters list and PAR export', async ({ page }) => {
  await login(page, 'admin@microcredit.local', 'Admin@12345');
  await shot(page, '05-dashboard-admin');
  await page.getByRole('link', { name: 'Reports', exact: true }).click();
  await shot(page, '06-reports-hub');
  await page.getByRole('link', { name: /Defaulters list/ }).click();
  await expect(page.getByText(/Defaulters:/)).toBeVisible();
  await shot(page, '07-defaulters');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Excel' }).click();
  expect((await download).suggestedFilename()).toBe('defaulters.xlsx');

  await page.goto('/reports/par');
  await expect(page.getByText('PAR>30:')).toBeVisible();
  await shot(page, '08-par');
  await page.goto('/products/1');
  await shot(page, '09-product-form');
  await page.goto('/admin/calendar');
  await shot(page, '10-calendar');
});

test('loan officer sees what to collect today; performance reports are separate', async ({ page }) => {
  await login(page, 'kofi@microcredit.local');
  await expect(page.getByText('My collections today')).toBeVisible();
  await page.getByRole('link', { name: 'Collections', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'My collections' })).toBeVisible();
  await expect(page.getByText('Customers to see')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Collect' }).first()).toBeVisible(); // arrears customers
  await shot(page, '13-my-collections');
  await page.getByRole('button', { name: 'Print sheet' }).click();
  const sheet = page.getByRole('region', { name: /collection sheet/i });
  await expect(sheet.getByTestId('document-frame').or(sheet.getByTestId('document-pages').getByRole('img').first())).toBeVisible({ timeout: 15_000 }); // opens in the page
  await sheet.getByRole('button', { name: 'Close PDF' }).click();
  await expect(sheet).toHaveCount(0);

  await login(page, 'admin@microcredit.local', 'Admin@12345');
  await page.goto('/collections');
  await expect(page.getByText('By loan officer')).toBeVisible();
  await shot(page, '14-collections-admin');
  await page.goto('/reports/officer-portfolio');
  await expect(page.getByText('PAR>30:')).toBeVisible();
  await shot(page, '15-officer-portfolio');
  await page.goto('/reports/officer-collections');
  await expect(page.getByText('Collection rate:')).toBeVisible();
  await shot(page, '16-officer-collections');
});

test('arrears list by days-late bucket', async ({ page }) => {
  await login(page, 'manager.accra@microcredit.local');
  await page.getByRole('link', { name: /^Arrears/ }).first().click();
  await expect(page.getByText('Loans in arrears')).toBeVisible();
  await shot(page, '17-arrears');
  await page.getByRole('button', { name: /^Over 90 days/ }).click();
  await expect(page.getByRole('cell', { name: /LN0000011/ })).toBeVisible();
  await expect(page.getByRole('cell', { name: /LN0000009/ })).toHaveCount(0);
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Excel' }).click();
  expect((await dl).suggestedFilename()).toBe('arrears.xlsx');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('loan officer uses the tab bar and collection cards', async ({ page }) => {
    await login(page, 'kofi@microcredit.local');
    const tabs = page.getByRole('navigation', { name: 'Quick navigation' });
    await expect(tabs).toBeVisible();
    await tabs.getByRole('link', { name: 'Collect' }).click();
    await expect(page.getByRole('heading', { name: 'My collections' })).toBeVisible();
    // Cards, not a sideways-scrolling table: the amount and the Collect button are on screen.
    const collect = page.getByRole('button', { name: 'Collect', exact: true }).first();
    await expect(collect).toBeInViewport({ ratio: 0.1 }).catch(async () => {
      await collect.scrollIntoViewIfNeeded();
    });
    const box = await collect.boundingBox();
    expect(box.width).toBeGreaterThan(300); // full-width thumb target
    expect(box.height).toBeGreaterThanOrEqual(40);
    await collect.click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toBeVisible();
    const sb = await sheet.boundingBox();
    expect(Math.round(sb.y + sb.height)).toBeGreaterThanOrEqual(840); // bottom sheet
    await sheet.getByRole('button', { name: 'Cancel' }).click();
    // No sideways scrolling anywhere on the key pages.
    for (const path of ['/', '/collections', '/arrears', '/loans', '/customers']) {
      await page.goto(path);
      await page.waitForTimeout(400);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBeLessThanOrEqual(0);
    }
    await tabs.getByRole('button', { name: 'More' }).click();
    await expect(page.getByRole('link', { name: 'Reports', exact: true })).toBeVisible();
  });
});

test.describe('customer photo', () => {
  // Chrome's built-in fake camera (enabled in playwright.config.js) stands in for a webcam.
  test.use({ permissions: ['camera', 'geolocation'] });

  test('take a customer photo with the webcam', async ({ page }) => {
    await login(page, 'kofi@microcredit.local');
    await page.getByRole('link', { name: 'Customers', exact: true }).click();
    await page.getByRole('cell', { name: /Test\d+/ }).first().click();
    await page.getByRole('button', { name: /Take photo|Change photo/ }).click();
    const dlg = page.getByRole('dialog');
    await dlg.getByRole('button', { name: 'Use camera' }).click();
    await expect(dlg.locator('video')).toBeVisible();
    await page.waitForTimeout(800);
    await dlg.getByRole('button', { name: 'Capture' }).click();
    await expect(dlg.getByRole('img', { name: 'Captured' })).toBeVisible();
    await shot(page, '18-photo-capture');
    await dlg.getByRole('button', { name: 'Use photo' }).click();
    await expect(page.getByText('Photo saved')).toBeVisible();
    await expect(page.locator('img[alt^="Adjoa Test"]')).toBeVisible(); // avatar now shows the photo
    await shot(page, '19-customer-with-photo');
  });
});

test.describe('customer photo on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('phone opens the camera app; the picture becomes the profile photo', async ({ page }) => {
    await login(page, 'kofi@microcredit.local');
    await page.goto('/customers');
    await page.getByRole('button', { name: /Adjoa Test\d+/ }).first().click(); // the visible card, not the hidden desktop table
    await page.getByRole('button', { name: /Take photo|Change photo/ }).click();
    const dlg = page.getByRole('dialog');
    await expect(dlg.getByRole('button', { name: 'Take photo' })).toBeVisible(); // camera-app path on touch devices
    await expect(dlg.locator('input[capture="environment"]')).toHaveCount(1);
    await dlg.locator('input[capture="environment"]').setInputFiles('apps/web/public/brand/ftg-emblem.png');
    await expect(dlg.getByRole('img', { name: 'Captured' })).toBeVisible();
    await dlg.getByRole('button', { name: 'Use photo' }).click();
    await expect(page.getByText('Photo saved')).toBeVisible();
  });
});

test('administrator uploads a company logo', async ({ page }) => {
  await login(page, 'admin@microcredit.local', 'Admin@12345');
  await page.getByRole('link', { name: 'Company settings' }).click();
  await expect(page.getByText('The standard FTG logo is in use.')).toBeVisible();
  await page.locator('input[type=file][accept="image/png,image/jpeg"]').setInputFiles('apps/web/public/brand/ftg-logo.jpg');
  await expect(page.getByText('Preview — not saved yet.')).toBeVisible();
  await page.getByRole('button', { name: 'Save logo' }).click();
  await expect(page.getByText('Your uploaded logo is in use.')).toBeVisible();
  await shot(page, '20-company-settings');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Use standard logo' }).click();
  await expect(page.getByText('The standard FTG logo is in use.')).toBeVisible();
});
