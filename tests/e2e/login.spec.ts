import { test, expect } from '@playwright/test';
import { resetDemo } from './reset';

test.beforeEach(async ({ request }) => resetDemo(request));

test('staff log in with a password, land on their screen, and log out', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('Username').fill('counter');
  await page.getByLabel('Password').fill('wrong');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page.getByRole('alert')).toHaveText('Wrong username or password');

  await page.getByLabel('Password').fill('demo1234');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL(/\/counter$/);
  await expect(page.getByRole('heading', { name: 'Counter' })).toBeVisible();

  // Staying logged in after a reload, and the counter cannot open the admin screen.
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/counter$/);

  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test('demo mode offers one-click logins for each role', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: /Grill/ }).click();
  await expect(page).toHaveURL(/\/station$/);
  await expect(page.getByRole('heading', { name: 'Grill / BBQ' })).toBeVisible();
});
