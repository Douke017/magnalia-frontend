import { EnvironmentInjector, createEnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  type ImagePreprocessWorkerRequest,
  type ImagePreprocessWorkerResponse,
  normalizeGrayscaleContrastOnCpu,
  stripJpegMetadataOnCpu,
  stripPngMetadataOnCpu,
} from './image-preprocessing.cpu';
import {
  CPU_IMAGE_WORKER_FACTORY,
  type CpuImageWorkerPort,
  ImagePreprocessingService,
} from './image-preprocessing.service';
import { handleCpuPreprocessWorkerMessage } from './image-preprocessing.worker';

function buildPngChunk(type: string, payload: readonly number[]): number[] {
  const len = payload.length;
  return [
    (len >>> 24) & 0xff,
    (len >>> 16) & 0xff,
    (len >>> 8) & 0xff,
    len & 0xff,
    type.charCodeAt(0),
    type.charCodeAt(1),
    type.charCodeAt(2),
    type.charCodeAt(3),
    ...payload,
    0xaa,
    0xbb,
    0xcc,
    0xdd,
  ];
}

describe('CPU image preprocessing Web Worker and metadata anonymization', () => {
  it('strips EXIF APP1 and COM comment segments from JPEG bytes on CPU while keeping image payload intact', () => {
    const jpegWithExifAndComment = new Uint8Array([
      0xff, 0xd8,
      0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46,
      0xff, 0xe1, 0x00, 0x06, 0x45, 0x78, 0x69, 0x66,
      0xff, 0xfe, 0x00, 0x05, 0x41, 0x6e, 0x61,
      0xff, 0xda, 0x00, 0x03, 0x01, 0x99, 0x88,
      0xff, 0xd9,
    ]);

    const result = stripJpegMetadataOnCpu(jpegWithExifAndComment);
    expect(result.strippedSegments).toBe(2);
    expect(Array.from(result.bytes)).toEqual([
      0xff, 0xd8,
      0xff, 0xe0, 0x00, 0x04, 0x4a, 0x46,
      0xff, 0xda, 0x00, 0x03, 0x01, 0x99, 0x88,
      0xff, 0xd9,
    ]);
  });

  it('strips ancillary eXIf and tEXt chunks from PNG bytes on CPU while keeping IHDR, IDAT, and IEND', () => {
    const ihdr = buildPngChunk('IHDR', [0x01, 0x02]);
    const text = buildPngChunk('tEXt', [0x41, 0x75, 0x74, 0x68]);
    const exif = buildPngChunk('eXIf', [0x47, 0x50, 0x53]);
    const idat = buildPngChunk('IDAT', [0x78, 0x9c]);
    const iend = buildPngChunk('IEND', []);
    const pngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      ...ihdr,
      ...text,
      ...exif,
      ...idat,
      ...iend,
    ]);

    const result = stripPngMetadataOnCpu(pngBytes);
    expect(result.strippedChunks).toBe(2);
    expect(Array.from(result.bytes)).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      ...ihdr,
      ...idat,
      ...iend,
    ]);
  });

  it('normalizes RGBA luminance and contrast on CPU without GPU dependencies', () => {
    const sample = new Uint8ClampedArray([
      40, 40, 40, 255,
      200, 200, 200, 255,
    ]);
    const normalized = normalizeGrayscaleContrastOnCpu(sample);
    expect(normalized[0]).toBe(0);
    expect(normalized[1]).toBe(0);
    expect(normalized[2]).toBe(0);
    expect(normalized[3]).toBe(255);
    expect(normalized[4]).toBe(255);
    expect(normalized[5]).toBe(255);
    expect(normalized[6]).toBe(255);
    expect(normalized[7]).toBe(255);
  });

  it('dispatches page preprocessing through the off-main-thread CPU Web Worker port', async () => {
    const messageListeners: Array<
      (event: MessageEvent<ImagePreprocessWorkerResponse>) => void
    > = [];
    let terminated = false;

    const fakeWorker: CpuImageWorkerPort = {
      addEventListener(type, listener) {
        if (type === 'message') {
          messageListeners.push(
            listener as (
              event: MessageEvent<ImagePreprocessWorkerResponse>,
            ) => void,
          );
        }
      },
      postMessage(request: ImagePreprocessWorkerRequest) {
        handleCpuPreprocessWorkerMessage(request, (response) => {
          for (const listener of messageListeners) {
            listener({ data: response } as MessageEvent<ImagePreprocessWorkerResponse>);
          }
        });
      },
      terminate() {
        terminated = true;
      },
    };

    const parentInjector = TestBed.inject(EnvironmentInjector);
    const childInjector = createEnvironmentInjector(
      [
        ImagePreprocessingService,
        { provide: CPU_IMAGE_WORKER_FACTORY, useValue: () => fakeWorker },
      ],
      parentInjector,
    );

    const service = childInjector.get(ImagePreprocessingService);
    const rawFile = new File(
      [
        new Uint8Array([
          0xff, 0xd8,
          0xff, 0xe1, 0x00, 0x05, 0x47, 0x50, 0x53,
          0xff, 0xd9,
        ]),
      ],
      'captura.jpg',
      { type: 'image/jpeg' },
    );

    const processed = await service.preprocessPageFile(rawFile);
    expect(processed.name).toBe('captura.jpg');
    expect(processed.type).toBe('image/jpeg');
    expect(Array.from(new Uint8Array(await processed.arrayBuffer()))).toEqual([
      0xff, 0xd8, 0xff, 0xd9,
    ]);

    childInjector.destroy();
    expect(terminated).toBe(true);
  });
});
