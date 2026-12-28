import { expect, test } from '@playwright/test';

test('the scheduled change is always three months ahead', async ({ page }) => {
  await page.clock.install({ time: new Date('2029-07-15T12:00:00Z') });
  await page.goto('/what-it-solves/');
  await expect(page.locator('[data-date="effective"]')).toHaveText('1 October 2029');
});

test('the example follows the calendar', async ({ page }) => {
  await page.clock.install({ time: new Date('2027-07-15T12:00:00Z') });
  await page.goto('/how-it-works/');
  await expect(page.getByText('Autumn plans')).toBeVisible();
  await expect(page.getByText('Effective 1 October 2027')).toBeVisible();
  await expect(page.locator('code').first()).toHaveText('GET /api/projections/Plans/v1?fby_at=2027-10-01T12:00:00Z');
});
