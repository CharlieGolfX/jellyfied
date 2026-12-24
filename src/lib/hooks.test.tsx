import { act, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@/test/renderHook';
import { fileToBase64 } from './fileToBase64';
import { useClock } from './useClock';
import { useReveal } from './useReveal';

describe('useClock', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
  });
  afterEach(() => vi.useRealTimers());

  it('moves on with every interval, in one timer for everyone who asks for that interval', () => {
    const a = renderHook(() => useClock(1000));
    const b = renderHook(() => useClock(1000));
    expect(vi.getTimerCount()).toBe(1);
    act(() => void vi.advanceTimersByTime(999));
    expect(a.result.current).toBe(1_000_000);
    act(() => void vi.advanceTimersByTime(1));
    expect([a.result.current, b.result.current]).toEqual([1_001_000, 1_001_000]);
    a.unmount();
    act(() => void vi.advanceTimersByTime(1000));
    expect(b.result.current).toBe(1_002_000);
    b.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('is right again after nobody looked at it for a while', () => {
    renderHook(() => useClock(5000)).unmount();
    vi.setSystemTime(9_000_000);
    expect(renderHook(() => useClock(5000)).result.current).toBe(9_000_000);
  });

  it('settles on a slow device, where time moves on during every render', () => {
    let time = 1_000_000;
    const now = vi.spyOn(Date, 'now').mockImplementation(() => ++time);
    let renders = 0;
    const { unmount } = renderHook(() => {
      renders += 1;
      return useClock(7000);
    });
    expect(renders).toBeLessThanOrEqual(2);
    unmount();
    now.mockRestore();
  });
});

describe('useReveal', () => {
  let near: ((entries: { isIntersecting: boolean }[]) => void) | null = null;
  beforeEach(() => {
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: (entries: { isIntersecting: boolean }[]) => void) {
          near = cb;
        }
        observe() {}
        disconnect() {
          near = null;
        }
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('shows another part each time the end comes near, until all is shown', () => {
    let setLength: (n: number) => void = () => {};
    function List() {
      const [total, setTotal] = useState(25);
      useEffect(() => {
        setLength = setTotal;
      }, [setTotal]);
      const { shown, endRef } = useReveal(total, 10, 'main', '0px');
      return (
        <main>
          <output>{shown}</output>
          {shown < total && <div ref={endRef} />}
        </main>
      );
    }
    const host = document.createElement('div');
    const root = createRoot(host);
    act(() => root.render(<List />));
    const shown = () => Number(host.querySelector('output')!.textContent);
    const end = (isIntersecting = true) => act(() => near?.([{ isIntersecting }]));
    expect(shown()).toBe(10);
    end(false);
    expect(shown()).toBe(10);
    end();
    expect(shown()).toBe(20);
    end();
    expect(shown()).toBe(25);
    expect(near).toBeNull();
    // A list that grew carries on from where it was.
    act(() => setLength(60));
    expect(shown()).toBe(25);
    end();
    expect(shown()).toBe(35);
    act(() => root.unmount());
  });
});

describe('fileToBase64', () => {
  it('is the content without the data URL around it', async () => {
    await expect(fileToBase64(new File(['Hello, wörld'], 'a.txt', { type: 'text/plain' }))).resolves.toBe('SGVsbG8sIHfDtnJsZA==');
  });

  it('fails when the file cannot be read', async () => {
    vi.spyOn(FileReader.prototype, 'readAsDataURL').mockImplementation(function (this: FileReader) {
      Object.defineProperty(this, 'error', { value: new DOMException('gone', 'NotFoundError') });
      this.onerror?.(new ProgressEvent('error') as ProgressEvent<FileReader>);
    });
    await expect(fileToBase64(new File([], 'a'))).rejects.toThrow('gone');
    vi.restoreAllMocks();
  });
});
