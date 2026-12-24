import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Guide } from './xmltv';

/** The worker that reads a programme guide, run here as an ordinary module. */

const GUIDE = `<?xml version="1.0"?><tv>
<programme start="20261220180000 +0000" stop="20261220190000 +0000" channel="one"><title>Evening news — æøå</title></programme>
<programme start="20261220180000 +0000" stop="20261220190000 +0000" channel="two"><title>Not asked for</title></programme>
</tv>`;
const bytes = new TextEncoder().encode(GUIDE);

const packed = async (data: Uint8Array<ArrayBuffer>) =>
  new Uint8Array(await new Response(inPieces(data, data.length).pipeThrough(new CompressionStream('gzip'))).arrayBuffer());

let answers: { guide?: Guide; error?: string }[];
const ask = async () => {
  self.onmessage!(
    new MessageEvent('message', {
      data: {
        url: 'https://media.example/guide',
        authorization: 'token',
        wanted: ['one'],
        from: Date.UTC(2026, 11, 20),
        to: Date.UTC(2026, 11, 21),
      },
    }),
  );
  await vi.waitFor(() => expect(answers).toHaveLength(1));
  return answers[0];
};
/** In small pieces, so that letters and tags are cut in half. */
const inPieces = (data: Uint8Array<ArrayBuffer>, size: number) =>
  new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(c) {
      for (let i = 0; i < data.length; i += size) c.enqueue(data.slice(i, i + size));
      c.close();
    },
  });
const respond = (body: ReadableStream | null, status = 200) => {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => ({ ok: status < 400, status, body }) as Response);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

beforeEach(async () => {
  answers = [];
  vi.stubGlobal('postMessage', (message: (typeof answers)[number]) => answers.push(message));
  vi.resetModules();
  await import('./guide.worker');
});
afterEach(() => {
  self.onmessage = null;
  vi.unstubAllGlobals();
});

describe('reading a guide', () => {
  it.each([
    ['as it is', async (data: typeof bytes) => data],
    ['packed', packed],
  ])('%s, for the channels asked for', async (_how, prepare) => {
    const fetchMock = respond(inPieces(await prepare(bytes), 7));
    const { guide } = await ask();
    expect([...guide!.keys()]).toEqual(['one']);
    expect(guide!.get('one')).toEqual([
      { start: Date.UTC(2026, 11, 20, 18), stop: Date.UTC(2026, 11, 20, 19), title: 'Evening news — æøå' },
    ]);
    expect(fetchMock.mock.calls[0][1]?.headers).toEqual({ Authorization: 'token' });
  });

  it('is empty when the file is', async () => {
    respond(inPieces(new Uint8Array(), 1));
    expect((await ask()).guide?.size).toBe(0);
  });

  it('says so when it cannot be fetched', async () => {
    respond(null, 502);
    expect((await ask()).error).toContain('502');
  });
});
