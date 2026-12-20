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

  it('gives a channel the same id every time', () => {
    expect(parsePlaylist(LIST, 'other').map((c) => c.id)).toEqual(channels.map((c) => c.id));
    expect(new Set(channels.map((c) => c.id)).size).toBe(3);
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

  it('understands offsets from UTC', () => {
    expect(xmltvTime('20261220053000 -0430')).toBe(at(10));
    expect(xmltvTime('soon')).toBeNaN();
  });

  it('lists a channel with or without its feed', () => {
    expect(guideIds('One.us@HD')).toEqual(['One.us@HD', 'One.us']);
    expect(guideIds('One.us')).toEqual(['One.us']);
  });
});
