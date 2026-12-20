import { guideReader } from './xmltv';

/** Fetches and reads a programme guide away from the page: unpacked, one can be tens of megabytes. */
export interface GuideRequest {
  url: string;
  authorization: string;
  wanted: string[];
  from: number;
  to: number;
}

async function read({ url, authorization, wanted, from, to }: GuideRequest) {
  const res = await fetch(url, { headers: { Authorization: authorization } });
  if (!res.ok || !res.body) throw new Error(String(res.status));
  const raw = res.body.getReader();
  const first = await raw.read();
  // Guides usually come as .gz files, which is in the file itself rather than in the headers.
  const zipped = first.value?.[0] === 0x1f && first.value[1] === 0x8b;
  let stream = new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(c) {
      if (first.value) c.enqueue(first.value);
      if (first.done) c.close();
    },
    async pull(c) {
      const { value, done } = await raw.read();
      if (done) c.close();
      else c.enqueue(value);
    },
  });
  if (zipped) stream = stream.pipeThrough(new DecompressionStream('gzip'));
  const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
  const guide = guideReader(new Set(wanted), from, to);
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return guide.done();
    guide.push(value);
  }
}

self.onmessage = (e: MessageEvent<GuideRequest>) => {
  read(e.data).then(
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker's has none
    (guide) => self.postMessage({ guide }),
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker's has none
    (err: unknown) => self.postMessage({ error: String(err) }),
  );
};
