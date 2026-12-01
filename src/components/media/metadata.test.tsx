import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BaseItemDto } from '@/api/types';
import { button, buttons, click, fill, submit } from '@/test/dom';
import { renderPage, type FakeServer } from '@/test/renderPage';
import { DetailsTab, toNumber } from './MetadataDetailsTab';
import { SegmentsTab } from './MetadataSegmentsTab';

const me = { Id: 'user-1', Name: 'demo', Policy: { IsAdministrator: true }, Configuration: {} };
afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('numbers as people write them', () => {
  it.each([
    ['2020', 2020],
    [' 7,5 ', 7.5],
    ['7.5', 7.5],
    ['0', 0],
    ['', null],
    ['  ', null],
    ['seven', null],
  ])('"%s" is %s', (text, number) => expect(toNumber(text)).toBe(number));
});

describe('editing the details of an item', () => {
  const film = {
    Id: 'film',
    Name: 'Film',
    Type: 'Movie',
    ProductionYear: 2020,
    PremiereDate: '2020-03-04T00:00:00.0000000Z',
    EndDate: '0001-01-01T00:00:00Z',
    CommunityRating: 7.5,
    OfficialRating: 'PG-13',
    Genres: ['Drama', 'Crime'],
    Tags: [],
    Studios: [{ Name: 'Mock Pictures', Id: 's' }],
    ProviderIds: { Imdb: 'tt1', Tmdb: '2' },
    Taglines: ['Once.'],
    People: [{ Name: 'Ada' }],
  } as unknown as BaseItemDto & Record<string, unknown>;
  const server: FakeServer = (path, init) => {
    if (path === '/Users/Me') return me;
    if ((init?.method ?? 'GET') !== 'GET') return null;
    if (path.endsWith('/MetadataEditor'))
      return {
        ParentalRatingOptions: [{ Name: 'G' }],
        ExternalIdInfos: [
          { Key: 'Imdb', Name: 'IMDb' },
          { Key: 'Imdb', Name: 'IMDb' },
        ],
      };
    return [];
  };
  const labelled = <T extends HTMLElement = HTMLInputElement>(name: string) => {
    const label = [...document.querySelectorAll('label')].find((l) => l.textContent!.startsWith(name))!;
    return label.querySelector<T>('input, select, textarea') as T;
  };
  const open = async (item = film) => {
    const onSaved = vi.fn();
    const page = await renderPage(<DetailsTab item={item} onSaved={onSaved} />, { server });
    const save = async () => {
      await submit(document.querySelector('form')!);
      await page.settle();
      return page.requests.find((r) => r.method === 'POST' && r.path === `/Items/${item.Id}`)?.body as Record<string, unknown> | undefined;
    };
    return { page, onSaved, save };
  };

  it('sends back everything that was not changed', async () => {
    const { page, onSaved, save } = await open();
    expect(await save()).toMatchObject({
      ...film,
      PremiereDate: '2020-03-04T00:00:00.000Z',
      EndDate: null,
      Studios: [{ Name: 'Mock Pictures' }],
      OriginalTitle: null,
      ForcedSortName: null,
    });
    expect(onSaved).toHaveBeenCalledOnce();
    page.unmount();
  });

  it('sends what was changed, tidied up', async () => {
    const { page, save } = await open();
    await fill(labelled('Title'), ' New ');
    await fill(labelled('Genres'), 'Horror, , Sci-Fi ,');
    await fill(labelled('Year'), '');
    await fill(labelled('Community rating'), '8,1');
    await fill(labelled('Tagline'), '');
    expect(await save()).toMatchObject({
      Name: 'New',
      Genres: ['Horror', 'Sci-Fi'],
      ProductionYear: null,
      CommunityRating: 8.1,
      Taglines: [],
    });
    page.unmount();
  });

  it('keeps ids it has no field for, and drops emptied ones', async () => {
    const { page, save } = await open();
    const imdb = [...document.querySelectorAll('input')].find((i) => i.value === 'tt1')!;
    await fill(imdb, ' ');
    expect((await save())!.ProviderIds).toEqual({ Tmdb: '2' });
    page.unmount();
  });

  it('keeps a rating the server does not list', async () => {
    const { page } = await open();
    const select = labelled<HTMLSelectElement>('Parental rating');
    expect([select.value, [...select.options].map((o) => o.value)]).toEqual(['PG-13', ['', 'PG-13', 'G']]);
    page.unmount();
  });

  it('is not saved without a title', async () => {
    const { page, save } = await open();
    await fill(labelled('Title'), '  ');
    expect(await save()).toBeUndefined();
    page.unmount();
  });

  it('only numbers what has a number', async () => {
    const episode = { ...film, Id: 'ep', Type: 'Episode', IndexNumber: 3, ParentIndexNumber: 0 } as typeof film;
    const first = await open(episode);
    await fill(labelled('Episode number'), '4');
    expect(await first.save()).toMatchObject({ IndexNumber: 4, ParentIndexNumber: 0 });
    first.page.unmount();
    document.body.replaceChildren();
    const second = await open();
    expect(labelled.bind(null, 'Episode number')).toThrow();
    expect(await second.save()).not.toHaveProperty('IndexNumber');
    second.page.unmount();
  });
});

describe('editing the skippable segments', () => {
  const episode = { Id: 'ep', Name: 'Pilot', Type: 'Episode', RunTimeTicks: 12_000_000_000 } as BaseItemDto;
  const intro = { Id: 'seg', ItemId: 'ep', Type: 'Intro', StartTicks: 100_000_000, EndTicks: 600_000_000 };
  type Plugin = 'whole' | 'oneByOne' | 'none' | 'broken';
  const open = async (plugin: Plugin, changed = false) => {
    const sent: { method: string; url: string; body?: unknown; ifMatch?: string }[] = [];
    const opened = await renderPage(<SegmentsTab item={episode} />, {
      server: (path) => (path === '/Users/Me' ? me : []),
      respond: (url, init) => {
        const path = url.pathname;
        const method = init?.method ?? 'GET';
        if (!path.startsWith('/MediaSegments')) return undefined;
        if (method !== 'GET')
          sent.push({
            method,
            url: path + url.search,
            body: init?.body ? JSON.parse(String(init.body)) : undefined,
            ifMatch: new Headers(init?.headers).get('If-Match') ?? undefined,
          });
        if (path === '/MediaSegments/ep') return Response.json({ Items: [intro], TotalRecordCount: 1 });
        if (plugin === 'none') return new Response('', { status: 404 });
        if (plugin === 'broken') return new Response('', { status: 500 });
        if (plugin === 'oneByOne') return method === 'GET' ? new Response('', { status: 405 }) : new Response(null, { status: 204 });
        if (method === 'PUT' && changed) return new Response('', { status: 412 });
        return Response.json(method === 'PUT' ? JSON.parse(String(init!.body)) : [intro], { headers: { ETag: '"v1"' } });
      },
    });
    return { page: opened, sent };
  };
  const times = () => [...document.querySelectorAll<HTMLInputElement>('[data-testid="segments-tab"] input')].map((i) => i.value);
  const inputs = () => [...document.querySelectorAll<HTMLInputElement>('[data-testid="segments-tab"] input')];

  it('saves them all at once, for the revision that was loaded', async () => {
    const { page, sent } = await open('whole');
    expect(times()).toEqual(['0:10', '1:00']);
    await fill(inputs()[1], '1:05');
    await click(button('Save'));
    await page.settle();
    expect(sent).toEqual([
      {
        method: 'PUT',
        url: '/MediaSegmentsApi/ep',
        ifMatch: '"v1"',
        body: [{ Id: 'seg', Type: 'Intro', StartTicks: 100_000_000, EndTicks: 650_000_000 }],
      },
    ]);
    expect(times()).toEqual(['0:10', '1:05']);
    page.unmount();
  });

  it('says so when someone else changed them in between', async () => {
    const { page, sent } = await open('whole', true);
    await fill(inputs()[1], '1:05');
    await click(button('Save'));
    await page.settle();
    expect(sent).toHaveLength(1);
    expect(buttons('Dismiss')).toHaveLength(1);
    page.unmount();
  });

  it('replaces a changed one with the plugin that takes one at a time', async () => {
    const { page, sent } = await open('oneByOne');
    await fill(inputs()[1], '1:05');
    await click(button('Save'));
    await page.settle();
    expect(sent.map((s) => `${s.method} ${s.url}`)).toEqual([
      'DELETE /MediaSegmentsApi/seg?itemId=ep&type=Intro',
      'POST /MediaSegmentsApi/ep?providerId=IntroSkipper',
    ]);
    expect(sent[1].body).toEqual({ ItemId: 'ep', Type: 'Intro', StartTicks: 100_000_000, EndTicks: 650_000_000 });
    page.unmount();
  });

  it('can only be looked at without a plugin', async () => {
    const { page } = await open('none');
    expect(buttons('Save')).toEqual([]);
    expect(page.text()).toContain('0:10');
    page.unmount();
  });

  it('reports a server that fails', async () => {
    const { page } = await open('broken');
    expect(page.container.querySelector('.text-danger')).not.toBeNull();
    page.unmount();
  });

  it('cannot be saved while something is wrong with them', async () => {
    const { page, sent } = await open('whole');
    await fill(inputs()[1], '0:05');
    await click(button('Save'));
    await page.settle();
    expect(sent).toEqual([]);
    page.unmount();
  });
});
