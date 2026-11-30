import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { mockJellyfin, signIn } from './mockJellyfin';

/** The year in review: its season, the debug page that opens it at any time, and the shared picture. */

async function home(page: Page, options: Parameters<typeof mockJellyfin>[1] = {}) {
  await mockJellyfin(page, options);
  await signIn(page);
  await expect(page.getByText('Recently Added in Movies')).toBeVisible();
}

/** Five hours of the mock movie in 2026, as the account's measured playtime. */
async function withPlaytime(page: Page) {
  const playtime = { version: 2, since: '2026-03-01', days: { '2026-03-01': { v: 18000, a: 0, i: { 'movie-1': [18000, 3, 18000] } } } };
  await page.route(/\/DisplayPreferences\/jellyfied-playtime/, (route) =>
    route.fulfill({ json: { Id: 'jellyfied-playtime', CustomPrefs: { playtime: JSON.stringify(playtime) } } }),
  );
  await page.route(/\/jellyfin\/Items\?.*\bids=/, (route) =>
    route.fulfill({
      json: {
        Items: [
          { Id: 'movie-1', Name: 'The Mock Movie', Type: 'Movie', RunTimeTicks: 60_000_000_000, Genres: ['Drama'], ProductionYear: 2020 },
        ],
        TotalRecordCount: 1,
      },
    }),
  );
}

async function toTheEnd(page: Page) {
  const next = page.getByRole('button', { name: 'Next', exact: true });
  for (let i = 0; i < 12 && (await next.isEnabled()); i++) await page.keyboard.press('ArrowRight');
  await expect(next).toBeDisabled();
}

test('in December the home page invites to it, until it was opened', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 5, 12));
  await withPlaytime(page);
  await home(page);
  // mockJellyfin answers everything under the server, so these come after it.
  await withPlaytime(page);
  await page.reload();
  await page.getByTestId('wrapped-invite').getByRole('link').click();
  await expect(page.getByRole('heading', { name: 'The year demo pressed play' })).toBeVisible();
  await expect(page.getByText(/since March 1, 2026/)).toBeVisible();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'You watched for 5 hours' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('Recently Added in Movies')).toBeVisible();
  await expect(page.getByTestId('wrapped-invite')).toBeHidden();
});

test('outside the season it is closed, also with the debug address for someone who is not an administrator', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 5, 12));
  await home(page);
  await page.getByRole('button', { name: 'Account menu' }).click();
  await expect(page.getByText('Your stats')).toBeVisible();
  await expect(page.getByText('Year in review')).toBeHidden();
  await page.goto('/wrapped?debug=full&year=2026');
  await expect(page.getByText('Your year in review opens on 1 December')).toBeVisible();
  await page.goto('/admin/debug');
  await expect(page.getByText('Administrator access required')).toBeVisible();
});

test('an administrator opens a made-up year from the debug page and saves the picture', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 5, 5, 12));
  await home(page, { admin: true });
  await page.goto('/admin/debug');
  await page.getByRole('button', { name: 'Open year in review' }).click();
  await expect(page.getByText('Test with made-up playtime')).toBeVisible();
  await toTheEnd(page);
  const poster = page.getByTestId('wrapped-poster');
  await expect(poster).toBeVisible();
  expect(await poster.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight])).toEqual([1080, 1920]);
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Save image' }).click();
  expect((await download).suggestedFilename()).toBe('jellyfied-2026.png');
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/admin\/debug$/);
});

test('shares the picture where the browser can', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(navigator, {
      canShare: (data: ShareData) => Boolean(data.files?.length),
      share: async (data: ShareData) => Object.assign(window, { shared: data.files?.map((f) => `${f.name} ${f.type}`) }),
    });
  });
  await home(page, { admin: true });
  await page.goto('/wrapped?debug=noArt&year=2026');
  await expect(page.getByTestId('wrapped')).toBeVisible();
  await toTheEnd(page);
  await page.getByRole('button', { name: 'Share', exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as { shared?: string[] }).shared)).toEqual(['jellyfied-2026.png image/png']);
});

test('every slide passes the accessibility checks', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Chromium only');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await home(page, { admin: true });
  await page.goto('/wrapped?debug=binge&year=2026');
  await expect(page.getByTestId('wrapped')).toBeVisible();
  const next = page.getByRole('button', { name: 'Next', exact: true });
  for (;;) {
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.html.slice(0, 160)}`))).toEqual([]);
    if (await next.isDisabled()) break;
    await next.click();
  }
});
