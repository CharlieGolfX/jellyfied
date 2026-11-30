import type { JellyfinApi } from '@/api/client';
import { cardImage, imageSrc } from '@/api/images';
import { formatNumber } from '@/lib/format';
import type { TopTitle, WrappedYear } from '@/lib/wrapped';
import { currentLanguage, t } from '@/i18n';

/**
 * The picture people share: their year as a film poster, with the title they watched most as the
 * key art and the rest of the year in the billing block. Drawn on a canvas, so that it looks the
 * same on every screen and needs nothing but the browser.
 */

export const POSTER_WIDTH = 1080;
export const POSTER_HEIGHT = 1920;
const INK = '#150a30';
const FIELD = '#33158a';
const GOLD = '#f2b01e';
const FONT = "Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
/** How narrow the billing block's letters are, as on a real poster. */
const SQUEEZE = 0.62;

/** The title the year was mostly about: the film or the show with the most time. */
export function headliner(year: WrappedYear): TopTitle | undefined {
  const [film, show] = [year.data.topFilms[0], year.data.topShows[0]];
  return film && show ? (film.seconds > show.seconds ? film : show) : (film ?? show);
}

/** An image the canvas may be read back with, or null if it can't be had. */
function loadImage(src: string | undefined): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = new Image();
    // Jellyfin may be at another address than the page.
    image.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 8000);
    image.onload = () => {
      window.clearTimeout(timer);
      resolve(image);
    };
    image.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    image.src = src;
  });
}

/** Words broken into lines of at most `width`. */
export function wrapText(text: string, width: number, measure: (text: string) => number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (line && measure(next) > width) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  return line ? [...lines, line] : lines;
}

/** The totals in a few words: "312 hours. 41 films. 268 episodes." */
export function totals(year: WrappedYear): string {
  const { seconds, films, episodes } = year.data;
  const hours = Math.round(seconds / 3600);
  return [
    t('wrapped.count.hours', { count: hours, n: formatNumber(hours) }),
    films > 0 && t('wrapped.count.films', { count: films, n: formatNumber(films) }),
    episodes > 0 && t('wrapped.count.episodes', { count: episodes, n: formatNumber(episodes) }),
  ]
    .filter(Boolean)
    .join('. ');
}

/** The credits, one a line: the shows, the films and the genres. */
function billing(year: WrappedYear, count = 3): string[] {
  const { topShows, topFilms, genres } = year.data;
  const names = (list: { name: string }[], n: number) => new Intl.ListFormat(currentLanguage()).format(list.slice(0, n).map((x) => x.name));
  return [
    topShows.length && t('wrapped.poster.starring', { names: names(topShows, count) }),
    topFilms.length && t('wrapped.poster.with', { names: names(topFilms, count) }),
    genres.length && t('wrapped.poster.genres', { names: names(genres, count) }),
  ].filter((line): line is string => Boolean(line));
}

/** What the poster says, for those who can't see it. */
export function posterText(year: WrappedYear, name: string): string {
  return [
    t('wrapped.poster.title', { name, year: year.data.year }),
    t(`wrapped.persona.${year.data.persona}.name`),
    totals(year),
    ...billing(year),
  ].join('. ');
}

export async function drawPoster(api: JellyfinApi, year: WrappedYear, name: string): Promise<Blob> {
  const top = headliner(year);
  const item = top && year.art.get(top.id);
  const image = await loadImage(item && imageSrc(api, cardImage(item, 'poster'), POSTER_WIDTH));
  try {
    return await paint(year, name, image);
  } catch (error) {
    // A picture from an address that doesn't allow reading it back: the poster without it.
    if (!image) throw error;
    return paint(year, name, null);
  }
}

function paint(year: WrappedYear, name: string, image: HTMLImageElement | null): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = POSTER_WIDTH;
  canvas.height = POSTER_HEIGHT;
  const c = canvas.getContext('2d');
  if (!c) throw new Error('No canvas');
  const center = POSTER_WIDTH / 2;
  const inner = POSTER_WIDTH - 140;

  c.fillStyle = image ? INK : FIELD;
  c.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT);
  c.textAlign = 'center';
  if (image) {
    const height = 1500;
    const scale = Math.max(POSTER_WIDTH / image.naturalWidth, height / image.naturalHeight);
    const [w, h] = [image.naturalWidth * scale, image.naturalHeight * scale];
    c.save();
    c.beginPath();
    c.rect(0, 0, POSTER_WIDTH, height);
    c.clip();
    c.drawImage(image, (POSTER_WIDTH - w) / 2, 0, w, h);
    c.restore();
    const shade = c.createLinearGradient(0, 760, 0, 1260);
    shade.addColorStop(0, 'rgba(21, 10, 48, 0)');
    shade.addColorStop(0.75, 'rgba(21, 10, 48, 0.94)');
    shade.addColorStop(1, INK);
    c.fillStyle = shade;
    c.fillRect(0, 760, POSTER_WIDTH, 760);
  } else {
    // Without key art the year itself is the picture.
    const digits = String(year.data.year);
    c.fillStyle = GOLD;
    c.font = `900 760px ${FONT}`;
    c.fillText(digits.slice(0, 2), center, 660, inner);
    c.fillText(digits.slice(2), center, 1210, inner);
    c.fillStyle = INK;
    c.fillRect(0, 1260, POSTER_WIDTH, POSTER_HEIGHT - 1260);
  }

  /** One line of text, smaller if it would not fit. */
  const line = (text: string, y: number, weight: number, size: number, color: string) => {
    let px = size;
    do c.font = `${weight} ${px}px ${FONT}`;
    while (c.measureText(text).width > inner && (px -= 2) > 24);
    c.fillStyle = color;
    c.fillText(text, center, y, inner);
  };
  line(t('wrapped.poster.title', { name, year: year.data.year }), 1390, 900, 128, '#ffffff');
  line(t(`wrapped.persona.${year.data.persona}.name`), 1468, 700, 54, GOLD);
  line(totals(year), 1552, 500, 42, '#ffffff');

  // The billing block: tall, narrow capitals.
  c.fillStyle = '#cfc6e6';
  // As large as keeps each credit on its line; with fewer names if they are long.
  let lines: string[] = [];
  fit: for (const count of [3, 2, 1]) {
    const credits = billing(year, count).map((credit) => credit.toLocaleUpperCase(currentLanguage()));
    for (let size = 50; size >= 38; size -= 2) {
      c.font = `500 ${size}px ${FONT}`;
      lines = credits.flatMap((credit) => wrapText(credit, inner / SQUEEZE, (text) => c.measureText(text).width));
      if (lines.length <= credits.length) break fit;
    }
  }
  c.save();
  c.translate(center, 1640);
  c.scale(SQUEEZE, 1);
  lines.slice(0, 4).forEach((text, i) => c.fillText(text, 0, i * 56, inner / SQUEEZE));
  c.restore();

  line('Jellyfied', 1872, 700, 34, '#a99ccb');

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No image'))), 'image/png');
  });
}
