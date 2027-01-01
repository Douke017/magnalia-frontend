import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { LocalVisionService } from './local-vision.service';
import { ImagePreprocessingService } from './image-preprocessing.service';
import type { VisionReply, VisionRequest, VisionResult } from './vision-protocol';

const empty: VisionResult = { lines: [], hasInk: false };

function setup() {
  const sent: { task: VisionRequest; reply: (result: VisionResult | null) => void }[] = [];
  const terminate = vi.fn();
  vi.stubGlobal(
    'Worker',
    class {
      terminate = terminate;
      onmessage?: (event: MessageEvent<VisionReply>) => void;
      postMessage(task: VisionRequest) {
        const callback = this.onmessage;
        sent.push({
          task,
          reply: (result) =>
            callback?.(new MessageEvent('message', { data: { id: task.id, result } })),
        });
      }
    },
  );
  const service = TestBed.inject(LocalVisionService);
  vi.spyOn(service, 'supported', 'get').mockReturnValue(true);
  return { service, sent, terminate };
}

describe('Local vision worker scheduling', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  it('runs overlapping requests in order without starting the backup reader', async () => {
    const { sent, service } = setup();
    const processor = TestBed.inject(ImagePreprocessingService);
    const backup = vi.spyOn(processor, 'read').mockResolvedValue([]);
    const locate = () =>
      processor.locate(
        { blob: new Blob(), width: 100, height: 100 },
        { corners: null, turn: 0, contrast: true },
        [],
        new AbortController().signal,
      );
    const one = locate(),
      two = locate();
    expect(sent).toHaveLength(1);
    sent[0].reply(empty);
    expect((await one).reader).toBe('lines');
    expect(backup).not.toHaveBeenCalled();
    expect(sent).toHaveLength(2);
    sent[1].reply(empty);
    expect((await two).reader).toBe('lines');
    expect(service.state()).toBe('ready');
  });
  it('does not start Tesseract when the panel closes during concurrent page preparation', async () => {
    const { service, sent } = setup();
    const processor = TestBed.inject(ImagePreprocessingService);
    const backup = vi.spyOn(processor, 'read').mockResolvedValue([]);
    const locate = () =>
      processor.locate(
        { blob: new Blob(), width: 100, height: 100 },
        { corners: null, turn: 0, contrast: true },
        [],
        new AbortController().signal,
      );
    const closing = Promise.allSettled([locate(), locate()]);
    service.close();
    expect(await closing).toMatchObject([
      { status: 'rejected', reason: { name: 'AbortError' } },
      { status: 'rejected', reason: { name: 'AbortError' } },
    ]);
    expect(backup).not.toHaveBeenCalled();
    expect(sent).toHaveLength(1);
  });

  it('preserves fallback for queued lookups after a real reader failure', async () => {
    const { service, sent } = setup();
    const controller = new AbortController();
    const results = Promise.allSettled([
      service.read(new Blob(), 'lines', controller.signal),
      service.read(new Blob(), 'words', controller.signal),
    ]);
    sent[0].reply(null);
    expect((await results).map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(service.state()).toBe('fallback');
    expect(sent).toHaveLength(1);
  });

  it('cancels a waiter during shared warmup without interrupting another caller', async () => {
    const { service, sent, terminate } = setup();
    service.warmUp();
    const cancel = new AbortController();
    const first = service.read(new Blob(), 'lines', cancel.signal);
    const second = service.read(new Blob(), 'detect', new AbortController().signal);
    const result = expect(second).resolves.toEqual(empty);
    cancel.abort();
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    expect(terminate).not.toHaveBeenCalled();
    sent[0].reply(empty);
    await vi.waitFor(() => expect(sent[1]?.task.type).toBe('detect'));
    sent[1].reply(empty);
    await result;
  });
  it('drops a queued image immediately and starts each timeout on dispatch', async () => {
    vi.useFakeTimers();
    const { service, sent, terminate } = setup();
    const skip = new AbortController();
    const first = service.read(new Blob(), 'lines', new AbortController().signal);
    const skipped = service.read(new Blob(), 'detect', skip.signal);
    const last = service.read(new Blob(), 'words', new AbortController().signal);
    skip.abort();
    await expect(skipped).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(29000);
    sent[0].reply(empty);
    await first;
    await vi.advanceTimersByTimeAsync(29000);
    expect(sent.map((s) => s.task.type)).toEqual(['lines', 'words']);
    sent[1].reply(empty);
    await expect(last).resolves.toEqual(empty);
    expect(terminate).not.toHaveBeenCalled();
  });
  it('replaces an aborted worker, discards its late reply and clears the queue on close', async () => {
    const { service, sent, terminate } = setup();
    const controller = new AbortController();
    const first = service.read(new Blob(), 'lines', controller.signal);
    const next = () => service.read(new Blob(), 'detect', new AbortController().signal);
    const second = next();
    controller.abort();
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    expect(terminate).toHaveBeenCalledOnce();
    sent[0].reply({ ...empty, hasInk: true });
    sent[1].reply(empty);
    await expect(second).resolves.toEqual(empty);
    const closing = Promise.allSettled([next(), next()]);
    service.close();
    expect((await closing).map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(sent).toHaveLength(3);
    expect(service.state()).toBe('idle');
    const fresh = next();
    sent[3].reply(empty);
    await expect(fresh).resolves.toEqual(empty);
  });
});
