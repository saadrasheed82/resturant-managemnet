// Cashier and admin screens (M4, M5): cancellations, unserved warning, cash closing, sold-out,
// price changes, branding, QR regeneration, staff deactivation, report and audit log.
import { test, expect, type Browser, type Page } from '@playwright/test';

async function staffPage(browser: Browser, account: RegExp): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await page.goto('/login');
  await page.getByRole('button', { name: account }).click();
  await expect(page).not.toHaveURL(/login/);
  return page;
}

async function tokenFor(page: Page, label: string): Promise<string> {
  const tables = (await (await page.request.get('/api/admin/tables')).json()) as {
    label: string;
    qrToken: string;
  }[];
  return tables.find((t) => t.label === label)!.qrToken;
}

async function phoneAt(browser: Browser, token: string): Promise<Page> {
  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await phone.goto(`/t/${token}`);
  return phone;
}

test('cashier cancels an item with a reason, is warned about unserved items, and closes cash', async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const admin = await staffPage(browser, /Admin/);
  const phone = await phoneAt(browser, await tokenFor(admin, 'T7'));
  await phone.getByRole('button', { name: 'Add Mint Margarita' }).click();
  await phone.getByRole('button', { name: 'Add Sweet Lassi' }).click();
  await phone.getByRole('button', { name: /Cart/ }).click();
  await phone.getByRole('button', { name: /Place order/ }).click();
  await expect(phone.getByText('Waiting for a waiter to confirm')).toBeVisible();

  const cashier = await staffPage(browser, /Cashier/);
  // Cashiers can confirm too (Waiter screen link)
  await cashier.getByRole('link', { name: 'Waiter' }).click();
  await cashier
    .getByRole('region', { name: 'Pending order table T7' })
    .getByRole('button', { name: 'Confirm' })
    .click();
  await cashier.getByRole('link', { name: 'Cashier' }).click();

  await cashier.getByRole('button', { name: 'Table T7 bill' }).click();
  const total = cashier.getByTestId('cashier-total');
  const before = await total.textContent();
  await cashier.getByRole('button', { name: 'Cancel', exact: true }).first().click();
  const dialog = cashier.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Cancel item' })).toBeDisabled();
  await dialog.getByLabel('Reason').fill('Customer changed mind');
  await dialog.getByRole('button', { name: 'Cancel item' }).click();
  await expect(total).not.toHaveText(before!);
  await expect(cashier.getByText('(Customer changed mind)')).toBeVisible();

  // The other item is not served: payment needs an explicit tick
  await cashier.getByRole('button', { name: 'Paid · Card' }).click();
  await expect(cashier.getByText(/item\(s\) are not served yet/)).toBeVisible();
  await expect(cashier.getByRole('button', { name: 'Mark paid' })).toBeDisabled();
  await cashier.getByLabel('Charge for unserved items').check();
  await cashier.getByRole('button', { name: 'Mark paid' }).click();
  await expect(cashier.getByRole('status')).toContainText('Bill #');

  await cashier.getByRole('tab', { name: 'Cash closing' }).click();
  await cashier.getByLabel('Counted cash (Rs)').fill('0');
  cashier.once('dialog', (d) => void d.accept());
  await cashier.getByRole('button', { name: 'Save cash closing' }).click();
  await expect(cashier.getByText('Closed ✓')).toBeVisible();

  // Admin's audit log shows the cancellation with its reason
  await admin.getByRole('tab', { name: 'Audit log' }).click();
  await admin.getByLabel('Action').selectOption('item.cancel');
  await expect(admin.getByText(/reason: Customer changed mind/)).toBeVisible();
});

test('admin: sold-out and price changes, branding, QR regeneration, staff deactivation, report', async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const admin = await staffPage(browser, /Admin/);
  const token = await tokenFor(admin, 'T8');
  const phone = await phoneAt(browser, token);
  await expect(phone.getByRole('button', { name: 'Add Kheer' })).toBeVisible();

  // Sold-out reaches the phone live
  await admin.getByRole('tab', { name: 'Menu' }).click();
  await admin.getByLabel('Kheer sold out').check();
  await expect(phone.getByRole('article', { name: 'Kheer' }).getByText('Sold out')).toBeVisible();
  await expect(phone.getByRole('button', { name: 'Add Kheer' })).toHaveCount(0);

  // Order Gulab Jamun, then change its price: the bill keeps the old price (FR-50, NFR-2)
  await phone.getByRole('button', { name: 'Add Gulab Jamun' }).click();
  await phone.getByRole('button', { name: /Cart/ }).click();
  await phone.getByRole('button', { name: /Place order/ }).click();
  await expect(phone.getByText('Waiting for a waiter to confirm')).toBeVisible();
  await admin.getByRole('link', { name: 'Waiter' }).click();
  await admin
    .getByRole('region', { name: 'Pending order table T8' })
    .getByRole('button', { name: 'Confirm' })
    .click();
  await admin.getByRole('link', { name: 'Admin' }).click();
  await admin.getByRole('tab', { name: 'Menu' }).click();
  await admin
    .getByRole('row', { name: /Gulab Jamun/ })
    .getByRole('button', { name: 'Edit' })
    .click();
  await admin.getByRole('dialog').getByLabel('Price').fill('999');
  await admin.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(admin.getByRole('row', { name: /Gulab Jamun/ })).toContainText('Rs 999');
  await phone.getByRole('button', { name: 'Bill', exact: true }).click();
  await expect(phone.getByTestId('bill-total')).toHaveText('Rs 250');

  // Rebrand: the customer page changes name at once
  await admin.getByRole('tab', { name: 'Settings' }).click();
  await admin.getByLabel('Restaurant name').fill('Karachi Kitchen');
  await admin.getByRole('button', { name: 'Save settings' }).click();
  await expect(phone.getByRole('heading', { name: 'Karachi Kitchen' })).toBeVisible();

  // Regenerating T8's code kills the old one
  await admin.getByRole('tab', { name: 'Tables & QR' }).click();
  admin.once('dialog', (d) => void d.accept());
  await admin.getByRole('region', { name: 'Table T8' }).getByRole('button', { name: 'New code' }).click();
  await expect.poll(() => tokenFor(admin, 'T8')).not.toBe(token);
  const stale = await (await browser.newContext()).newPage();
  await stale.goto(`/t/${token}`);
  await expect(stale.getByRole('heading', { name: 'This code is not valid' })).toBeVisible();

  // Deactivated staff are logged out and cannot log in
  const waiter = await staffPage(browser, /Waiter/);
  await admin.getByRole('tab', { name: 'Staff' }).click();
  await admin
    .getByRole('row', { name: /waiter/ })
    .getByRole('button', { name: 'Edit' })
    .click();
  await admin
    .getByRole('dialog')
    .getByLabel(/Active/)
    .uncheck();
  await admin.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(admin.getByRole('row', { name: /waiter/ })).toContainText('Deactivated');
  expect((await waiter.request.get('/api/waiter/pending')).status()).toBe(401);

  // Daily report loads with figures
  await admin.getByRole('tab', { name: 'Daily report' }).click();
  await expect(admin.getByText('Total sales')).toBeVisible();
});
