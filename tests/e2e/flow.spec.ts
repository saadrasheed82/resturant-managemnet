// The core slice end to end (M2): scan → order → confirm → station → served → bill → paid → feedback.
// Each role uses its own browser context, like separate devices in the restaurant.
import { test, expect, type Browser, type Page } from '@playwright/test';
import { resetDemo } from './reset';

test.beforeEach(async ({ request }) => resetDemo(request));

async function staffPage(browser: Browser, account: RegExp): Promise<Page> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto('/login');
  await page.getByRole('button', { name: account }).click();
  return page;
}

async function tableToken(browser: Browser, label: string): Promise<string> {
  const ctx = await browser.newContext();
  const res = await ctx.request.post('/api/auth/demo-login', { data: { username: 'admin' } });
  expect(res.ok()).toBeTruthy();
  const tables = (await (await ctx.request.get('/api/admin/tables')).json()) as {
    label: string;
    qrToken: string;
  }[];
  await ctx.close();
  return tables.find((t) => t.label === label)!.qrToken;
}

test('a table orders, the counter confirms, the kitchen cooks, the counter serves and takes payment', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const token = await tableToken(browser, 'T3');

  // Customer phone
  const phoneCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  const phone = await phoneCtx.newPage();
  await phone.goto(`/t/${token}`);
  await expect(phone.getByText('Table T3')).toBeVisible();
  await phone.getByRole('button', { name: 'Add Chicken Tikka', exact: true }).click();
  await phone.getByRole('button', { name: 'Add Chicken Tikka Pizza' }).click();
  await phone.getByRole('dialog').getByText('Medium').click();
  await phone
    .getByRole('dialog')
    .getByRole('button', { name: /^Add Rs/ })
    .click();
  await phone.getByRole('button', { name: /Cart/ }).click();
  await phone.getByRole('button', { name: 'Increase Chicken Tikka', exact: true }).click();
  await phone.getByLabel('Note for Chicken Tikka', { exact: true }).fill('extra raita');
  // 2 × 650 + 1500
  await expect(phone.getByTestId('cart-total')).toHaveText('Rs 2,800');
  await phone.getByRole('button', { name: /Place order/ }).click();
  await expect(phone.getByText('Waiting for the counter to confirm')).toBeVisible();

  // The counter confirms the new phone's first order
  const counter = await staffPage(browser, /Counter/);
  const pending = counter.getByRole('region', { name: 'Pending order table T3' });
  await expect(pending).toContainText('Chicken Tikka');
  await pending.getByRole('button', { name: 'Confirm' }).click();
  await expect(pending).toHaveCount(0);

  // Status reaches the phone live
  await expect(phone.getByText('Confirmed', { exact: true }).first()).toBeVisible();

  // Grill and pizza stations see only their own items
  const grill = await staffPage(browser, /Grill/);
  const tikka = grill.getByRole('article', { name: 'Chicken Tikka for table T3' });
  await expect(tikka).toContainText('extra raita');
  await expect(grill.getByText('Chicken Tikka Pizza')).toHaveCount(0);
  await tikka.getByRole('button', { name: 'Start preparing' }).click();
  await expect(phone.getByText('Preparing').first()).toBeVisible();
  await tikka.getByRole('button', { name: 'Ready ✓' }).click();
  await expect(grill.getByText('All caught up ✓')).toBeVisible();

  const pizza = await staffPage(browser, /Pizza/);
  const pz = pizza.getByRole('article', { name: 'Chicken Tikka Pizza for table T3' });
  await pz.getByRole('button', { name: 'Start preparing' }).click();
  await pz.getByRole('button', { name: 'Ready ✓' }).click();

  // The counter serves both
  await counter.getByRole('tab', { name: /Ready to serve/ }).click();
  const ready = counter.getByRole('region', { name: 'Ready for table T3' });
  await expect(ready.getByRole('button', { name: 'Served' })).toHaveCount(2);
  await ready.getByRole('button', { name: 'Served' }).first().click();
  await expect(ready.getByRole('button', { name: 'Served' })).toHaveCount(1);
  await ready.getByRole('button', { name: 'Served' }).click();
  await expect(counter.getByText('Nothing ready to serve.')).toBeVisible();

  // The phone is trusted now: its next order goes straight to the kitchen
  await phone.getByRole('button', { name: /Menu/ }).click();
  await phone.getByRole('button', { name: 'Add Mint Margarita' }).click();
  await phone.getByRole('button', { name: /Cart/ }).click();
  await phone.getByRole('button', { name: /Place order/ }).click();
  await expect(phone.getByText('Order sent to the kitchen')).toBeVisible();
  const drinks = await staffPage(browser, /Drinks/);
  const marg = drinks.getByRole('article', { name: 'Mint Margarita for table T3' });
  await marg.getByRole('button', { name: 'Start preparing' }).click();
  await marg.getByRole('button', { name: 'Ready ✓' }).click();
  await counter
    .getByRole('region', { name: 'Ready for table T3' })
    .getByRole('button', { name: 'Served' })
    .click();

  // Customer asks for the bill
  await phone.getByRole('button', { name: /Request bill/ }).click();
  await expect(phone.getByRole('button', { name: /Bill requested/ })).toBeVisible();
  await phone.getByRole('button', { name: 'Bill', exact: true }).click();
  await expect(phone.getByTestId('bill-total')).toHaveText('Rs 3,250');

  // The counter sees the request, gives 10% off, takes cash
  await counter.getByRole('tab', { name: /Tables & bills/ }).click();
  const t3 = counter.getByRole('button', { name: 'Table T3 bill' });
  await expect(t3).toContainText('Bill requested');
  await t3.click();
  await expect(counter.getByTestId('counter-total')).toHaveText('Rs 3,250');
  await counter.getByRole('button', { name: 'Bill discount' }).click();
  await counter.getByLabel('Percent off').fill('10');
  await counter.getByLabel('Reason').fill('Regular customer');
  await counter.getByRole('button', { name: 'Apply discount' }).click();
  await expect(counter.getByTestId('counter-total')).toHaveText('Rs 2,925');
  await expect(phone.getByTestId('bill-total')).toHaveText('Rs 2,925');
  await counter.getByRole('button', { name: 'Paid · Cash' }).click();
  await counter.getByRole('button', { name: 'Mark paid' }).click();
  await expect(counter.getByRole('status')).toContainText('Bill #');

  // Phone shows thanks, feedback and the Google link; the old key can no longer order
  await expect(phone.getByText('Thank you for dining with us!')).toBeVisible();
  await expect(phone.getByRole('link', { name: /Review us on Google/ })).toBeVisible();
  await phone.getByRole('radio', { name: '4 stars' }).click();
  await phone.getByRole('button', { name: 'Send feedback' }).click();
  await expect(phone.getByText('Thanks for your feedback!')).toBeVisible();

  const key = await phone.evaluate((t) => localStorage.getItem(`rm.device.${t}`), token);
  const late = await phone.request.post('/api/public/orders', {
    headers: { 'X-Device-Key': key! },
    data: { idempotencyKey: 'late-order-0001', items: [{ sizeId: 1, qty: 1 }] },
  });
  expect(late.status()).toBe(410);
});

test('an invalid table code shows a clear message', async ({ page }) => {
  await page.goto('/t/not-a-real-token-123');
  await expect(page.getByRole('heading', { name: 'This code is not valid' })).toBeVisible();
});

test('the counter rejects an order and the customer sees the reason; customer can cancel before confirmation', async ({
  browser,
}) => {
  const token = await tableToken(browser, 'T5');
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await phone.goto(`/t/${token}`);
  await phone.getByRole('button', { name: 'Add Mint Margarita' }).click();
  await phone.getByRole('button', { name: /Cart/ }).click();
  await phone.getByRole('button', { name: /Place order/ }).click();
  await expect(phone.getByText('Waiting for the counter to confirm')).toBeVisible();

  const counter = await staffPage(browser, /Counter/);
  await counter
    .getByRole('region', { name: 'Pending order table T5' })
    .getByRole('button', { name: 'Reject' })
    .click();
  await counter.getByLabel('Reason').fill('Prank order');
  await counter.getByRole('button', { name: 'Reject order' }).click();
  await expect(phone.getByText('Reason: Prank order')).toBeVisible();

  // Next order: the customer cancels it themselves
  await phone.getByRole('button', { name: /Menu/ }).click();
  await phone.getByRole('button', { name: 'Add Mint Margarita' }).click();
  await phone.getByRole('button', { name: /Cart/ }).click();
  await phone.getByRole('button', { name: /Place order/ }).click();
  phone.once('dialog', (d) => void d.accept());
  await phone.getByRole('button', { name: 'Cancel order' }).click();
  await expect(phone.getByText('Cancelled', { exact: true }).first()).toBeVisible();
  await expect(phone.getByRole('button', { name: 'Cancel order' })).toHaveCount(0);
});
