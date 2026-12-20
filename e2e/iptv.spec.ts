import { expect, test } from '@playwright/test';
import { mockIptv, mockJellyfin, signIn } from './mockJellyfin';

/** IPTV against a mocked container: finding a channel, and what happens when it is off the air. */

test('IPTV is under Libraries; channels can be searched, filtered and watched', async ({ page }) => {
  await mockJellyfin(page);
  await mockIptv(page);
  await signIn(page);
  await page.getByRole('link', { name: 'IPTV', exact: true }).click();
  const channels = page.getByTestId('iptv-channels').getByRole('link');
  await expect(channels).toHaveCount(3);
  // From the guide, which is read in a worker.
  await expect(page.getByText('The Mock Report')).toBeVisible();

  await page.getByPlaceholder('Search channels').fill('spain');
  await expect(channels).toHaveCount(2);
  await expect(page).toHaveURL(/q=spain/);
  await page.getByLabel('Category').selectOption('Movies');
  await expect(channels).toHaveCount(1);
  await page.getByLabel('Category').selectOption('');

  await page.getByRole('link', { name: 'Mock Cine' }).click();
  await expect(page.getByRole('heading', { name: 'Mock Cine' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('can’t be played');
  const opened = page.waitForRequest('**/jellyfied-api/iptv/open');
  await page.getByRole('button', { name: 'Try through the server' }).click();
  expect((await opened).postDataJSON()).toEqual({ source: 'source1', url: 'https://tv.example/cine.m3u8' });

  // The next channel of what was searched for, not of all channels; and back to that search.
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('alert').getByRole('button', { name: 'Next channel' }).click();
  await expect(page.getByRole('heading', { name: 'Mock Kids' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByPlaceholder('Search channels')).toHaveValue('spain');
  await expect(channels).toHaveCount(2);
});

test('there is no IPTV without the container', async ({ page }) => {
  await mockJellyfin(page);
  await signIn(page);
  await expect(page.getByRole('link', { name: 'Movies', exact: true }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'IPTV', exact: true })).toHaveCount(0);
});
