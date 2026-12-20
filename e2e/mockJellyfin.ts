import type { Page, Route, WebSocketRoute } from '@playwright/test';
import { readFileSync } from 'node:fs';

/**
 * A small fake Jellyfin server, answered from inside the browser, so the smoke tests need no real
 * server. It knows one user (demo / secret), one library and one movie.
 */
export const SERVER = '/jellyfin';
export const USER = { name: 'demo', password: 'secret' };

const user = {
  Id: 'user-1',
  Name: USER.name,
  ServerId: 'server-1',
  HasPassword: true,
  Policy: { IsAdministrator: false },
  Configuration: { OrderedViews: [], SubtitleMode: 'Default', EnableNextEpisodeAutoPlay: true },
};

const library = { Id: 'lib-movies', Name: 'Movies', Type: 'CollectionFolder', CollectionType: 'movies', IsFolder: true };

const movie = {
  Id: 'movie-1',
  Name: 'The Mock Movie',
  Type: 'Movie',
  MediaType: 'Video',
  ProductionYear: 2020,
  RunTimeTicks: 60_000_000_000,
  Overview: 'A film that exists only in this test.',
  Genres: ['Drama'],
  UserData: { Played: false, IsFavorite: false, PlaybackPositionTicks: 0 },
};

/** Fields of the wrong type, as a misbehaving plugin might send: rendering this item throws. */
const brokenMovie = { ...movie, Id: 'movie-broken', Name: 'Broken', Genres: 5, People: 5, Studios: 5, MediaSources: 5, Tags: 5 };

const list = (items: unknown[]) => ({ Items: items, TotalRecordCount: items.length, StartIndex: 0 });

interface MockOptions {
  /** Sign the demo user in as an administrator. */
  admin?: boolean;
  /** Fill the movie library with 260 films, ten for each letter, and add a second library. */
  big?: boolean;
  /** Sign in as someone else than demo (same password). */
  as?: { id: string; name: string };
  /** Called with the realtime connection, so a test can play the server's side of it. */
  onSocket?: (ws: WebSocketRoute) => void;
  /** Give the mock movie a file to play: eight seconds of a test pattern and a tone (WebM). */
  playable?: boolean;
}

/** The playable movie's one media source, played directly from fixtures/sample.webm. */
const sampleSource = {
  Id: 'source-1',
  Protocol: 'File',
  Container: 'webm',
  Size: 67_862,
  RunTimeTicks: 80_000_000,
  SupportsDirectPlay: true,
  SupportsDirectStream: true,
  SupportsTranscoding: false,
  MediaStreams: [
    { Type: 'Video', Index: 0, Codec: 'vp9', Width: 320, Height: 180, IsDefault: true },
    { Type: 'Audio', Index: 1, Codec: 'opus', Channels: 1, Language: 'eng', IsDefault: true },
  ],
  DefaultAudioStreamIndex: 1,
};

const shows = { Id: 'lib-shows', Name: 'Shows', Type: 'CollectionFolder', CollectionType: 'tvshows', IsFolder: true };

/** "A film 01" … "Z film 10": years 2000 to 2002 in turn, every other one a comedy. */
const manyMovies = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].flatMap((letter, l) =>
  Array.from({ length: 10 }, (_, n) => ({
    ...movie,
    Id: `film-${letter}${n + 1}`,
    Name: `${letter} film ${String(n + 1).padStart(2, '0')}`,
    ProductionYear: 2000 + ((l * 10 + n) % 3),
    genreId: n % 2 ? 'g-comedy' : 'g-drama',
  })),
);

/** A show in the "Shows" library: twelve seasons, more than fit across, of 24 episodes each. */
const series = { Id: 'show-1', Name: 'The Mock Show', Type: 'Series', IsFolder: true, ChildCount: 12, UserData: { Played: false } };
const seasons = Array.from({ length: 12 }, (_, i) => i + 1).map((n) => ({
  Id: `season-${n}`,
  Name: `Season ${n}`,
  Type: 'Season',
  IsFolder: true,
  IndexNumber: n,
  SeriesId: series.Id,
  SeriesName: series.Name,
  UserData: { Played: false },
}));
const episodes = seasons.flatMap((season) =>
  Array.from({ length: 24 }, (_, i) => ({
    ...movie,
    Id: `ep-${season.IndexNumber}-${i + 1}`,
    Name: `Episode ${i + 1} of ${season.Name}`,
    Type: 'Episode',
    IndexNumber: i + 1,
    ParentIndexNumber: season.IndexNumber,
    SeasonId: season.Id,
    SeasonName: season.Name,
    SeriesId: series.Id,
    SeriesName: series.Name,
  })),
);

const sortName = (name: string) => name.replace(/^The /, '').toUpperCase();

/** A library's items the way the server would return them: filtered, ordered and cut to the asked page. */
function libraryItems(all: (typeof movie & { genreId?: string })[], q: URLSearchParams) {
  const values = (key: string) => (q.get(key) ?? '').split(',').filter(Boolean);
  const years = values('years');
  const genres = values('genreIds');
  let items = all.filter(
    (m) =>
      (years.length === 0 || years.includes(String(m.ProductionYear))) &&
      (genres.length === 0 || genres.includes(m.genreId ?? '')) &&
      (!q.has('nameLessThan') || sortName(m.Name) < q.get('nameLessThan')!) &&
      (!q.has('nameStartsWith') || sortName(m.Name).startsWith(q.get('nameStartsWith')!)),
  );
  items = [...items].sort((a, b) => sortName(a.Name).localeCompare(sortName(b.Name)));
  if (q.get('sortOrder') === 'Descending') items.reverse();
  const start = Number(q.get('startIndex') ?? 0);
  const limit = q.has('limit') ? Number(q.get('limit')) : items.length;
  return { Items: items.slice(start, start + limit), TotalRecordCount: items.length, StartIndex: start };
}

const policy = { IsAdministrator: true, EnableAllFolders: true, MaxParentalRating: null, BlockedTags: [], AccessSchedules: [] };
const backup = {
  ServerVersion: '10.11.0',
  DateCreated: '2026-10-01T03:00:00Z',
  Path: '/config/data/backups/jellyfin-backup-20261001030000.zip',
  Options: { Metadata: true, Trickplay: false, Subtitles: false, Database: true },
};
const ratings = [
  { Name: 'Unrated' },
  { Name: 'G', Value: 0, RatingScore: { score: 0, subScore: 0 } },
  { Name: 'PG-13', Value: 13, RatingScore: { score: 13, subScore: 0 } },
  { Name: 'FSK-12', Value: 13, RatingScore: { score: 13, subScore: 0 } },
  { Name: 'R', Value: 17, RatingScore: { score: 17, subScore: 0 } },
];

const serverConfig = {
  ServerName: 'Mock Server',
  UICulture: 'en-US',
  PreferredMetadataLanguage: 'en',
  MetadataCountryCode: 'US',
  DummyChapterDuration: 0,
  ChapterImageResolution: 'MatchSource',
  TrickplayOptions: {
    EnableHwAcceleration: false,
    ScanBehavior: 'NonBlocking',
    ProcessPriority: 'BelowNormal',
    Interval: 10000,
    WidthResolutions: [320],
  },
};

function answer(route: Route, options: MockOptions): { status?: number; body?: unknown } {
  const who = options.as ? { ...user, Id: options.as.id, Name: options.as.name } : user;
  const me = options.admin ? { ...who, Policy: { ...who.Policy, IsAdministrator: true } } : who;
  const request = route.request();
  const url = new URL(request.url());
  const path = url.pathname.slice(SERVER.length);
  const method = request.method();

  if (path === '/System/Info/Public') {
    return { body: { ServerName: 'Mock Server', Version: '10.11.0', Id: 'server-1', StartupWizardCompleted: true } };
  }
  if (path === '/Users/Public') return { body: [] };
  if (path === '/QuickConnect/Enabled') return { body: false };
  if (path === '/Branding/Configuration')
    return { body: { LoginDisclaimer: '<b>Private</b> server. Be kind.', CustomCss: '', SplashscreenEnabled: false } };
  if (path === '/Users/AuthenticateByName') {
    const body = request.postDataJSON() as { Username?: string; Pw?: string };
    if (body.Username !== (options.as?.name ?? USER.name) || body.Pw !== USER.password) return { status: 401 };
    return { body: { User: me, AccessToken: 'mock-token', ServerId: 'server-1' } };
  }

  // Everything else needs the token the login handed out.
  // (A second account, "guest", can be put in the browser's storage by a test; it has its own token.)
  if (!/Token="(mock|guest)-token"/.test(request.headers().authorization ?? '')) return { status: 401 };

  if (path === '/Users/Me') return { body: me };
  // The server dashboard.
  if (path === '/Users') return { body: [me] };
  if (path === '/SyncPlay/List') return { body: [] };
  if (path === '/System/Info') return { body: { ServerName: 'Mock Server', Version: '10.11.0', OperatingSystem: 'Linux', Id: 'server-1' } };
  if (path === '/Items/Counts') return { body: { MovieCount: 1, SeriesCount: 0, EpisodeCount: 0, SongCount: 0, AlbumCount: 0 } };
  if (path === '/System/Info/Storage') return { status: 404 };
  if (['/ScheduledTasks', '/Localization/Countries', '/Plugins', '/Packages', '/web/ConfigurationPages'].includes(path))
    return { body: [] };
  if (path === '/System/Configuration' && method === 'GET') return { body: serverConfig };
  if (path === `/Items/${movie.Id}/MetadataEditor`)
    return { body: { ExternalIdInfos: [], ParentalRatingOptions: [], Countries: [], Cultures: [] } };
  if (path === '/Sessions/Logout') return { status: 204 };
  if (path === `/Users/${user.Id}` && method === 'GET')
    return { body: { ...me, Policy: { ...policy, IsAdministrator: Boolean(options.admin) } } };
  if (path === '/Localization/Options')
    return {
      body: [
        { Name: 'English', Value: 'en-US' },
        { Name: 'Deutsch', Value: 'de' },
      ],
    };
  if (path === '/Library/MediaFolders') return { body: list([library]) };
  if (path === '/Localization/ParentalRatings') return { body: ratings };
  if (path === '/Backup' && method === 'GET') return { body: [backup] };
  if (path === '/Backup/Create') return { body: backup };
  if (path === '/Repositories' && method === 'GET')
    return { body: [{ Name: 'Jellyfin Stable', Url: 'https://repo.jellyfin.org/files/plugin/manifest.json', Enabled: true }] };
  if (path === '/System/Configuration/metadata' && method === 'GET') return { body: { UseFileCreationTimeForDateAdded: true } };
  if (path === '/System/Configuration/xbmcmetadata' && method === 'GET')
    return { body: { UserId: null, ReleaseDateFormat: 'yyyy-MM-dd', SaveImagePathsInNfo: false, EnablePathSubstitution: true } };
  if (path === '/UserViews') return { body: list(options.big ? [library, shows] : [library]) };
  if (path === '/Items/Latest') return { body: [movie] };
  if (path === '/Items/Filters' && options.big) return { body: { Years: [2000, 2001, 2002], OfficialRatings: [], Tags: [] } };
  if (path === '/Items/Filters2' && options.big)
    return {
      body: {
        Genres: [
          { Id: 'g-comedy', Name: 'Comedy' },
          { Id: 'g-drama', Name: 'Drama' },
        ],
      },
    };
  if (path === '/Items' && url.searchParams.get('parentId') === shows.Id && options.big) return { body: list([series]) };
  if (path === '/Items' && url.searchParams.has('parentId'))
    return { body: libraryItems(options.big ? manyMovies : [movie], url.searchParams) };
  if (options.big) {
    if (path === `/Shows/${series.Id}/Seasons`) return { body: list(seasons) };
    if (path === `/Shows/${series.Id}/Episodes`)
      return { body: list(episodes.filter((e) => e.SeasonId === url.searchParams.get('seasonId'))) };
    const shown = [series, ...seasons, ...episodes].find((i) => path === `/Items/${i.Id}`);
    if (shown) return { body: shown };
    if (/^\/Items\/ep-[^/]+\/PlaybackInfo$/.test(path)) return { body: { MediaSources: [], PlaySessionId: 'play-1' } };
  }
  // A search finds the one movie, or with the large library all 260 of them.
  if (path === '/Items') return { body: list(url.searchParams.has('searchTerm') ? (options.big ? manyMovies : [movie]) : []) };
  if (path === `/Items/${library.Id}`) return { body: library };
  if (path === `/Items/${movie.Id}`) return { body: movie };
  if (path === `/Items/${brokenMovie.Id}`) return { body: brokenMovie };
  if (/^\/Items\/[^/]+$/.test(path)) return { status: 404 };
  if (/\/(SpecialFeatures|LocalTrailers)$/.test(path) || path === '/Sessions' || path === '/Localization/Cultures') return { body: [] };
  // There is no media behind the mock movie unless it is playable: the player opens and reports that.
  if (path === `/Items/${movie.Id}/PlaybackInfo`)
    return { body: { MediaSources: options.playable ? [sampleSource] : [], PlaySessionId: 'play-1' } };
  if (method !== 'GET') return { status: 204 };
  return { body: list([]) };
}

let sampleFile: Buffer | undefined;
const sample = () => (sampleFile ??= readFileSync(new URL('./fixtures/sample.webm', import.meta.url)));

export async function mockJellyfin(page: Page, options: MockOptions = {}) {
  // What the container's entrypoint writes when JELLYFIN_URL is set.
  await page.route('**/config.js', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `window.JELLYFIED_CONFIG = { serverUrl: "${SERVER}", lockServer: true };`,
    }),
  );
  // The realtime connection (remote control, SyncPlay): accepted, and silent unless a test speaks.
  await page.routeWebSocket(`**${SERVER}/socket**`, (ws) => options.onSocket?.(ws));
  await page.route(`**${SERVER}/**`, (route) => {
    // No artwork: the cards fall back to their placeholders.
    if (/\/Images\/|\/UserImage/.test(route.request().url())) return route.fulfill({ status: 404 });
    if (options.playable && new URL(route.request().url()).pathname === `${SERVER}/Videos/${movie.Id}/stream`)
      return route.fulfill({ contentType: 'video/webm', body: sample() });
    const { status = 200, body } = answer(route, options);
    return route.fulfill({ status, contentType: 'application/json', body: body === undefined ? '' : JSON.stringify(body) });
  });
  // The update check in the server status menu: never the real GitHub. Set up last, so the
  // server's route above (whose address also has "/jellyfin/" in it) does not take it.
  await page.route('https://api.github.com/repos/**/releases/latest', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify(
        route.request().url().includes('/jellyfin/jellyfin/')
          ? { tag_name: 'v10.11.5', html_url: 'https://github.com/jellyfin/jellyfin/releases/tag/v10.11.5' }
          : { tag_name: 'v99.0.0', html_url: 'https://github.com/CharlieGolfX/jellyfied/releases/tag/v99.0.0' },
      ),
    }),
  );
}

export async function signIn(page: Page, name = USER.name) {
  await page.goto('/');
  await page.getByLabel('Username').fill(name);
  await page.getByLabel('Password').fill(USER.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

/** The container's IPTV, switched on, with a source of three channels that are all off the air. */
export async function mockIptv(page: Page) {
  await page.route('**/jellyfied-api/iptv/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/settings'))
      return route.fulfill({ json: { enabled: true, allowRelay: true, sources: [{ id: 'source1', name: 'Mock', enabled: true }] } });
    if (path.endsWith('/playlist/source1'))
      return route.fulfill({
        contentType: 'text/plain',
        body: [
          '#EXTM3U',
          '#EXTINF:-1 tvg-id="News.us" group-title="News",Mock News (720p)\nhttps://tv.example/news.m3u8',
          '#EXTINF:-1 tvg-id="Cine.es" group-title="Movies",Mock Cine [Geo-blocked]\nhttps://tv.example/cine.m3u8',
          '#EXTINF:-1 tvg-id="Kids.es" group-title="Kids",Mock Kids\nhttps://tv.example/kids.m3u8',
        ].join('\n'),
      });
    if (path.endsWith('/guide/source1')) {
      const time = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString().replace(/[-:T]|\..*/g, '');
      return route.fulfill({
        contentType: 'application/octet-stream',
        body: `<tv><programme start="${time(-1)}" stop="${time(1)}" channel="News.us"><title>The Mock Report</title></programme></tv>`,
      });
    }
    if (path.endsWith('/open')) return route.fulfill({ json: { url: '/jellyfied-api/iptv/relay?mock' } });
    return route.fulfill({ status: 502 });
  });
  await page.route('https://tv.example/**', (route) => route.fulfill({ status: 503 }));
}
