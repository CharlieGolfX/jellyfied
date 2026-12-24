import { describe, expect, it } from 'vitest';
import { filterChannels, filterOptions, mergeChannels, parsePlaylist } from './playlist';
import { guideIds, guideReader, nowAndNext, xmltvTime } from './xmltv';

const LIST = `#EXTM3U
#EXTINF:-1 tvg-id="Uno.es@SD" tvg-logo="https://logos.example/1.png" group-title="News;General",Canal Uno, Málaga (1080p) [Geo-blocked]
https://one.example/live.m3u8
#EXTINF:-1 tvg-id="Two.uk@HD" group-title="Undefined",Two [Not 24/7]
#EXTVLCOPT:http-referrer=https://two.example/
http://two.example/live.m3u8
#EXTINF:-1,Dash only
https://dash.example/live.mpd
#EXTINF:-1 group-title="News",
https://nameless.example/x
`.replaceAll('\n', '\r\n');
const channels = parsePlaylist(LIST, 's');

describe('reading a channel list', () => {
  it('takes the details of each channel apart', () => {
    expect(channels[0]).toMatchObject({
      name: 'Canal Uno, Málaga',
      url: 'https://one.example/live.m3u8',
      logo: 'https://logos.example/1.png',
      country: 'ES',
      categories: ['News', 'General'],
      quality: '1080p',
      geoBlocked: true,
      notAlways: false,
      needsHeaders: false,
    });
    expect(channels[1]).toMatchObject({ name: 'Two', country: 'GB', categories: [], notAlways: true, needsHeaders: true });
  });

  it('leaves out formats no browser plays, and names the nameless after their host', () => {
    expect(channels.map((c) => c.name)).toEqual(['Canal Uno, Málaga', 'Two', 'nameless.example']);
  });

  it('knows which need headers a browser cannot send', () => {
    const needs = (attrs: string, option = '') =>
      parsePlaylist(`#EXTINF:-1 ${attrs},A\n${option}\nhttps://a.example/x`, 's')[0].needsHeaders;
    expect([needs('http-referer="https://a.example"'), needs('http-referrer="https://a.example"'), needs('tvg-id="a"')]).toEqual([
      true,
      true,
      false,
    ]);
    expect(needs('', '#EXTVLCOPT:http-user-agent=TV')).toBe(true);
  });

  it('gives a channel the same id every time', () => {
    expect(parsePlaylist(LIST, 'other').map((c) => c.id)).toEqual(channels.map((c) => c.id));
    expect(new Set(channels.map((c) => c.id)).size).toBe(3);
  });

  it('reads the rest of a list with an address that is not one', () => {
    const text = '#EXTM3U\n#EXTINF:-1,\nhttp://[broken\n#EXTINF:-1,Good\nhttps://tv.example/good.m3u8\n';
    expect(parsePlaylist(text, 's').map((c) => c.name)).toContain('Good');
  });
});

describe('the list of channels', () => {
  const find = (query: string, category = '', country = '') => filterChannels(channels, { query, category, country }).map((c) => c.name);

  it('puts sources together, with a channel they share once', () => {
    expect(mergeChannels([channels, parsePlaylist(LIST, 'other')])).toHaveLength(3);
  });

  it('is searched by name, country and category, whatever the accents', () => {
    expect(find('malaga')).toEqual(['Canal Uno, Málaga']);
    expect(find('spain news')).toEqual(['Canal Uno, Málaga']);
    expect(find('nothing')).toEqual([]);
  });

  it('is narrowed down by category and country', () => {
    expect(find('', 'News')).toEqual(['Canal Uno, Málaga', 'nameless.example']);
    expect(find('', 'News', 'ES')).toEqual(['Canal Uno, Málaga']);
    expect(filterOptions(channels).countries).toEqual([
      { value: 'ES', label: 'Spain', n: 1 },
      { value: 'GB', label: 'United Kingdom', n: 1 },
    ]);
  });
});

describe('a programme guide', () => {
  const at = (h: number) => Date.UTC(2026, 11, 20, h);
  const XML = `<tv><channel id="a"/><programme start="20261220110000 +0100" stop="20261220120000 +0100" channel="a"><title lang="en">Tom &amp; Jerry &#39;s</title></programme>
<programme start="20261220080000" stop="20261220090000" channel="a"><title>Over</title></programme>
<programme start="20261220110000 +0000" stop="20261220120000 +0000" channel="a"><desc>x</desc><title><![CDATA[Later]]></title></programme>
<programme start="20261220100000 +0000" stop="20261220120000 +0000" channel="b"><title>Not wanted</title></programme></tv>`;

  it.each([1, 7, 10_000])('is read in pieces of %i letters', (size) => {
    const reader = guideReader(new Set(['a']), at(10), at(24));
    for (let i = 0; i < XML.length; i += size) reader.push(XML.slice(i, i + size));
    const guide = reader.done();
    expect([...guide.keys()]).toEqual(['a']);
    expect(guide.get('a')).toEqual([
      { start: at(10), stop: at(11), title: "Tom & Jerry 's" },
      { start: at(11), stop: at(12), title: 'Later' },
    ]);
    expect(nowAndNext(guide.get('a'), at(10) + 1)).toMatchObject({ now: { title: "Tom & Jerry 's" }, next: { title: 'Later' } });
  });

  it('lets a programme without an end run until the next one', () => {
    const programme = (hour: string, title: string) =>
      `<programme start="20261220${hour}0000" channel="a"><title>${title}</title></programme>`;
    const reader = guideReader(new Set(['a', 'b']), at(10), at(24));
    reader.push(programme('06', 'Over') + programme('09', 'On now') + programme('12', 'Last'));
    reader.push(programme('06', 'Long gone').replace('channel="a"', 'channel="b"'));
    const guide = reader.done();
    expect(guide.get('a')).toEqual([
      { start: at(9), stop: at(12), title: 'On now' },
      { start: at(12), stop: at(14), title: 'Last' },
    ]);
    expect(guide.has('b')).toBe(false);
  });

  it('understands offsets from UTC', () => {
    expect(xmltvTime('20261220053000 -0430')).toBe(at(10));
    expect(xmltvTime('soon')).toBeNaN();
  });

  it('lists a channel with or without its feed', () => {
    expect(guideIds('One.us@HD')).toEqual(['One.us@HD', 'One.us']);
    expect(guideIds('One.us')).toEqual(['One.us']);
  });
});
