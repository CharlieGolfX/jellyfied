import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BaseItemDto } from '@/api/types';
import { button, buttons, click, fill } from '@/test/dom';
import { renderPage, type FakeServer } from '@/test/renderPage';
import LiveTvPage from '../LiveTv';
import { ProgramDialog } from './ProgramDialog';
import { Scheduled } from './Scheduled';
import { SeriesRecordingDialog } from './SeriesRecordingDialog';

const list = (Items: unknown[]) => ({ Items, TotalRecordCount: Items.length, StartIndex: 0 });
const now = Date.parse('2026-05-05T18:30:00Z');
const program = {
  Id: 'prog',
  Name: 'The News',
  Type: 'LiveTvProgram',
  ChannelId: 'ch',
  ChannelName: 'One',
  StartDate: '2026-05-05T18:00:00Z',
  EndDate: '2026-05-05T19:00:00Z',
  Overview: 'What happened.',
} as unknown as BaseItemDto;
const defaults = {
  Id: 'd',
  ProgramId: 'prog',
  Priority: 3,
  PrePaddingSeconds: 60,
  PostPaddingSeconds: 420,
  RecordNewOnly: true,
  KeepUpTo: 0,
};
let policy: object;
let details: object;
let timers: unknown[];
const server: FakeServer = (path, init) => {
  if ((init?.method ?? 'GET') !== 'GET') return null;
  if (path === '/Users/Me') return { Id: 'user-1', Name: 'demo', Policy: policy, Configuration: {} };
  if (path === '/LiveTv/Programs/prog') return { ...program, ...details };
  if (path === '/LiveTv/Timers/Defaults') return defaults;
  if (path === '/LiveTv/Timers') return list(timers);
  if (path === '/LiveTv/SeriesTimers') return list([{ Id: 'st', Name: 'The Show', ChannelName: 'One', RecordNewOnly: true }]);
  if (path === '/LiveTv/SeriesTimers/st') return { ...defaults, Id: 'st', KeepUpTo: 4 };
  if (path === '/LiveTv/Channels')
    return list([
      { Id: 'ch', Name: 'One', Type: 'TvChannel', ChannelNumber: '1', CurrentProgram: program },
      { Id: 'ch2', Name: 'Two', Type: 'TvChannel' },
    ]);
  return list([]);
};
const changes = (page: Awaited<ReturnType<typeof renderPage>>) =>
  page.requests.filter((r) => r.method !== 'GET' && r.path.startsWith('/LiveTv')).map((r) => [r.method, r.path, r.body]);

beforeEach(() => {
  policy = { IsAdministrator: false, EnableLiveTvManagement: true };
  details = {};
  timers = [
    { Id: 't2', Name: 'Later', ChannelName: 'One', StartDate: '2026-05-06T18:00:00Z', EndDate: '2026-05-06T19:00:00Z' },
    {
      Id: 't1',
      Name: 'Sooner',
      ChannelName: 'One',
      StartDate: '2026-05-05T18:00:00Z',
      EndDate: '2026-05-05T19:00:00Z',
      Status: 'InProgress',
    },
  ];
});
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('a programme in the guide', () => {
  const open = (at = now) => renderPage(<ProgramDialog program={program} now={at} onClose={() => {}} />, { server });

  it("is recorded with the server's defaults for it", async () => {
    const page = await open();
    await click(button('Record'));
    await page.settle();
    expect(changes(page)).toEqual([['POST', '/LiveTv/Timers', defaults]]);
    page.unmount();
  });

  it('that is to be recorded can be called off, alone or with its series', async () => {
    details = { TimerId: 't1', SeriesTimerId: 'st' };
    const page = await open();
    expect(buttons('Record')).toEqual([]);
    await click(button('Cancel recording'));
    await page.settle();
    await click(button('Cancel series recording'));
    await page.settle();
    expect(changes(page).map(([method, path]) => `${String(method)} ${String(path)}`)).toEqual([
      'DELETE /LiveTv/Timers/t1',
      'DELETE /LiveTv/SeriesTimers/st',
    ]);
    page.unmount();
  });

  it('can only be watched while it airs, and not be recorded once it is over', async () => {
    const before = await open(now - 3_600_000);
    expect([buttons('Watch now').length, buttons('Record').length]).toEqual([0, 1]);
    before.unmount();
    document.body.replaceChildren();
    const during = await open();
    expect([buttons('Watch now').length, buttons('Record').length]).toEqual([1, 1]);
    during.unmount();
    document.body.replaceChildren();
    const after = await open(Date.parse(program.EndDate!));
    expect([buttons('Watch now').length, buttons('Record').length]).toEqual([0, 0]);
    after.unmount();
  });

  it('cannot be recorded by those who may not', async () => {
    policy = { IsAdministrator: false, EnableLiveTvManagement: false };
    const page = await open();
    expect([buttons('Watch now').length, buttons('Record').length]).toEqual([1, 0]);
    page.unmount();
  });
});

describe('recording a series', () => {
  const selects = () => [...document.querySelectorAll<HTMLSelectElement>('[data-testid="series-recording"] select')];

  it('keeps what the server gave along with what was chosen', async () => {
    const page = await renderPage(<SeriesRecordingDialog name="The News" target={{ programId: 'prog' }} onClose={() => {}} />, { server });
    // A padding that isn't one of the usual ones is kept on offer.
    expect(selects().map((s) => s.value)).toEqual(['1', '7', '0']);
    await fill(selects()[0], '5');
    await fill(selects()[2], '10');
    await click(
      document.querySelector('[data-testid="series-recording"] [role="switch"], [data-testid="series-recording"] input[type="checkbox"]')!,
    );
    await click([...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].findLast((b) => b.textContent !== '')!);
    await page.settle();
    expect(changes(page)).toEqual([
      [
        'POST',
        '/LiveTv/SeriesTimers',
        { ...defaults, PrePaddingSeconds: 300, KeepUpTo: 10, RecordNewOnly: false, RecordAnyChannel: false, RecordAnyTime: false },
      ],
    ]);
    page.unmount();
  });

  it('that exists is changed', async () => {
    const onClose = vi.fn();
    const page = await renderPage(<SeriesRecordingDialog name="The Show" target={{ seriesTimerId: 'st' }} onClose={onClose} />, { server });
    expect(selects()[2].value).toBe('4');
    await fill(selects()[2], '0');
    await click(button('Save'));
    await page.settle();
    expect(changes(page)).toMatchObject([['POST', '/LiveTv/SeriesTimers/st', { Id: 'st', KeepUpTo: 0, PostPaddingSeconds: 420 }]]);
    expect(onClose).toHaveBeenCalledOnce();
    page.unmount();
  });
});

describe('what will be recorded', () => {
  it('is listed soonest first, and can be called off', async () => {
    const page = await renderPage(<Scheduled />, { server });
    expect(page.text().indexOf('Sooner')).toBeLessThan(page.text().indexOf('Later'));
    expect(page.text()).toContain('The Show');
    await click(button('Cancel recording Sooner'));
    await page.settle();
    expect(changes(page).map(([, path]) => path)).toEqual(['/LiveTv/Timers/t1']);
    page.unmount();
  });

  it('is only shown to those who may not change it', async () => {
    policy = {};
    const page = await renderPage(<Scheduled />, { server });
    expect(page.text()).toContain('Sooner');
    expect(page.container.querySelector('button')).toBeNull();
    page.unmount();
  });
});

describe('the Live TV page', () => {
  it('lists the channels with what is on', async () => {
    const page = await renderPage(<LiveTvPage library={{ Id: 'tv', Name: 'Live TV', Type: 'CollectionFolder' } as BaseItemDto} />, {
      server,
    });
    expect(page.crashes).toEqual([]);
    expect(page.text()).toContain('The News');
    expect(page.text()).toContain('No guide information');
    expect(buttons('Watch Two')).toHaveLength(1);
    page.unmount();
  });
});
