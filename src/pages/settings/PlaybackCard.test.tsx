import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserConfiguration } from '@/api/types';
import { button, click, field, fill } from '@/test/dom';
import { renderPage, type FakeServer } from '@/test/renderPage';
import { PlaybackCard } from './PlaybackCard';

let version: string;
let saved: UserConfiguration;
const server: FakeServer = (path, init) => {
  if (init?.method === 'POST') return null;
  if (path === '/Users/Me') return { Id: 'user-1', Name: 'demo', Policy: {}, Configuration: { ...saved, OrderedViews: ['films'] } };
  if (path === '/System/Info/Public') return { Version: version };
  if (path === '/Localization/Cultures')
    return [
      { DisplayName: 'Norwegian', ThreeLetterISOLanguageName: 'nor' },
      { DisplayName: 'English', ThreeLetterISOLanguageName: 'eng' },
    ];
  return undefined;
};
const AUDIO = 'Preferred audio language';
const SUBTITLES = 'Preferred subtitle language';
const options = (name: string) => [...field<HTMLSelectElement>(name).options].map((o) => o.text);
const playsDefault = () =>
  [...document.querySelectorAll('[role="switch"]')]
    .find((s) => (s.closest('label') ?? s).textContent?.includes('Play default audio track'))!
    .getAttribute('aria-checked') === 'true';
const open = () => renderPage(<PlaybackCard saved={saved} />, { server });

beforeEach(() => {
  version = '12.4.0';
  saved = { PlayDefaultAudioTrack: true, SubtitleMode: 'Default' } as UserConfiguration;
});
afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.replaceChildren();
});

describe('preferred languages', () => {
  it('can be a specific language or the original one, for audio and subtitles apart', async () => {
    const page = await open();
    expect(options(AUDIO)).toEqual(['Any language', 'Original language', 'English', 'Norwegian']);
    expect(options(SUBTITLES)).toEqual(options(AUDIO));
    await fill(field<HTMLSelectElement>(AUDIO), 'OriginalLanguage');
    await fill(field<HTMLSelectElement>(SUBTITLES), 'nor');
    await click(button('Save'));
    await page.settle();
    expect(page.requests.find((r) => r.method === 'POST' && r.path === '/Users/Configuration')?.body).toEqual({
      AudioLanguagePreference: 'OriginalLanguage',
      SubtitleLanguagePreference: 'nor',
      PlayDefaultAudioTrack: false,
      SubtitleMode: 'Default',
      OrderedViews: ['films'],
    });
    page.unmount();
  });

  it("turns off playing the file's default audio once an audio language is chosen, not for subtitles", async () => {
    const page = await open();
    await fill(field<HTMLSelectElement>(SUBTITLES), 'OriginalLanguage');
    expect(playsDefault()).toBe(true);
    await fill(field<HTMLSelectElement>(AUDIO), 'eng');
    expect(playsDefault()).toBe(false);
    page.unmount();
  });

  it('has no original language on a server that does not know it, unless it is already chosen', async () => {
    version = '10.11.5';
    saved.SubtitleLanguagePreference = 'OriginalLanguage';
    const page = await open();
    expect(options(AUDIO)).toEqual(['Any language', 'English', 'Norwegian']);
    expect(field<HTMLSelectElement>(SUBTITLES).value).toBe('OriginalLanguage');
    page.unmount();
  });
});
