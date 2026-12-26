export type SupportedPageMimeType = 'image/jpeg' | 'image/png';

export interface ImagePreprocessWorkerRequest {
  readonly id: number;
  readonly buffer: ArrayBuffer;
  readonly mimeType: SupportedPageMimeType;
}

export type ImagePreprocessWorkerResponse =
  | {
      readonly id: number;
      readonly ok: true;
      readonly buffer: ArrayBuffer;
      readonly strippedMetadataCount: number;
    }
  | {
      readonly id: number;
      readonly ok: false;
      readonly reason: string;
    };

export interface CpuWasmImageKernel {
  readonly memory: WebAssembly.Memory;
  normalizeLuminance(byteOffset: number, byteLength: number): void;
}

const PNG_HEADER = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

const PNG_STRIPPABLE_CHUNKS = new Set([
  'eXIf',
  'tEXt',
  'zTXt',
  'iTXt',
  'tIME',
]);

function isJpegStrippableMarker(marker: number): boolean {
  return (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
}

function isStandaloneJpegMarker(marker: number): boolean {
  return (
    marker === 0xd8 ||
    marker === 0xd9 ||
    marker === 0x01 ||
    (marker >= 0xd0 && marker <= 0xd7)
  );
}

export function stripJpegMetadataOnCpu(input: Uint8Array): {
  readonly bytes: Uint8Array;
  readonly strippedSegments: number;
} {
  if (input.length < 4 || input[0] !== 0xff || input[1] !== 0xd8) {
    return { bytes: input, strippedSegments: 0 };
  }

  const keptRanges: Array<readonly [number, number]> = [[0, 2]];
  let cursor = 2;
  let strippedSegments = 0;

  while (cursor < input.length) {
    if (input[cursor] !== 0xff) {
      return { bytes: input, strippedSegments: 0 };
    }

    const segmentStart = cursor;
    while (cursor < input.length && input[cursor] === 0xff) {
      cursor += 1;
    }
    if (cursor >= input.length) {
      keptRanges.push([segmentStart, input.length]);
      break;
    }

    const marker = input[cursor]!;
    cursor += 1;

    if (marker === 0xd9 || marker === 0xda) {
      keptRanges.push([segmentStart, input.length]);
      cursor = input.length;
      break;
    }

    if (isStandaloneJpegMarker(marker)) {
      keptRanges.push([segmentStart, cursor]);
      continue;
    }

    if (cursor + 2 > input.length) {
      return { bytes: input, strippedSegments: 0 };
    }

    const segmentLength = (input[cursor]! << 8) | input[cursor + 1]!;
    if (segmentLength < 2 || cursor + segmentLength > input.length) {
      return { bytes: input, strippedSegments: 0 };
    }

    const segmentEnd = cursor + segmentLength;
    if (isJpegStrippableMarker(marker)) {
      strippedSegments += 1;
    } else {
      keptRanges.push([segmentStart, segmentEnd]);
    }
    cursor = segmentEnd;
  }

  if (strippedSegments === 0) {
    return { bytes: input, strippedSegments: 0 };
  }

  const totalLength = keptRanges.reduce(
    (sum, [start, end]) => sum + (end - start),
    0,
  );
  const output = new Uint8Array(totalLength);
  let writeOffset = 0;
  for (const [start, end] of keptRanges) {
    output.set(input.subarray(start, end), writeOffset);
    writeOffset += end - start;
  }
  return { bytes: output, strippedSegments };
}

function readUint32BigEndian(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset]! << 24) >>> 0) +
    ((bytes[offset + 1]! << 16) |
      (bytes[offset + 2]! << 8) |
      bytes[offset + 3]!)
  );
}

function hasPngSignature(bytes: Uint8Array): boolean {
  if (bytes.length < PNG_HEADER.length) {
    return false;
  }
  return PNG_HEADER.every((expected, idx) => bytes[idx] === expected);
}

export function stripPngMetadataOnCpu(input: Uint8Array): {
  readonly bytes: Uint8Array;
  readonly strippedChunks: number;
} {
  if (!hasPngSignature(input) || input.length <= PNG_HEADER.length) {
    return { bytes: input, strippedChunks: 0 };
  }

  const keptRanges: Array<readonly [number, number]> = [[0, PNG_HEADER.length]];
  let cursor: number = PNG_HEADER.length;
  let strippedChunks = 0;

  while (cursor < input.length) {
    if (cursor + 12 > input.length) {
      return { bytes: input, strippedChunks: 0 };
    }
    const dataLength = readUint32BigEndian(input, cursor);
    const chunkTotal = 12 + dataLength;
    if (cursor + chunkTotal > input.length) {
      return { bytes: input, strippedChunks: 0 };
    }
    const chunkType = String.fromCharCode(
      input[cursor + 4]!,
      input[cursor + 5]!,
      input[cursor + 6]!,
      input[cursor + 7]!,
    );
    const chunkEnd = cursor + chunkTotal;
    if (PNG_STRIPPABLE_CHUNKS.has(chunkType)) {
      strippedChunks += 1;
    } else {
      keptRanges.push([cursor, chunkEnd]);
    }
    cursor = chunkEnd;
    if (chunkType === 'IEND') {
      break;
    }
  }

  if (strippedChunks === 0) {
    return { bytes: input, strippedChunks: 0 };
  }

  const totalLength = keptRanges.reduce(
    (sum, [start, end]) => sum + (end - start),
    0,
  );
  const output = new Uint8Array(totalLength);
  let writeOffset = 0;
  for (const [start, end] of keptRanges) {
    output.set(input.subarray(start, end), writeOffset);
    writeOffset += end - start;
  }
  return { bytes: output, strippedChunks };
}

export function normalizeGrayscaleContrastOnCpu(
  rgba: Uint8ClampedArray,
  wasmKernel?: CpuWasmImageKernel | null,
): Uint8ClampedArray {
  if (rgba.length === 0 || rgba.length % 4 !== 0) {
    return rgba;
  }

  if (wasmKernel) {
    const view = new Uint8Array(wasmKernel.memory.buffer);
    if (view.byteLength >= rgba.byteLength) {
      view.set(rgba, 0);
      wasmKernel.normalizeLuminance(0, rgba.byteLength);
      return new Uint8ClampedArray(view.slice(0, rgba.byteLength));
    }
  }

  const output = new Uint8ClampedArray(rgba.length);
  let minLum = 255;
  let maxLum = 0;

  for (let i = 0; i < rgba.length; i += 4) {
    const lum = (77 * rgba[i]! + 150 * rgba[i + 1]! + 29 * rgba[i + 2]!) >> 8;
    if (lum < minLum) minLum = lum;
    if (lum > maxLum) maxLum = lum;
    output[i] = lum;
    output[i + 1] = lum;
    output[i + 2] = lum;
    output[i + 3] = rgba[i + 3]!;
  }

  const span = maxLum - minLum;
  if (span > 16 && span < 255) {
    for (let i = 0; i < output.length; i += 4) {
      const stretched = Math.round(((output[i]! - minLum) * 255) / span);
      output[i] = stretched;
      output[i + 1] = stretched;
      output[i + 2] = stretched;
    }
  }

  return output;
}

export function preprocessImageBytesOnCpu(input: {
  readonly bytes: Uint8Array;
  readonly mimeType: SupportedPageMimeType;
}): {
  readonly bytes: Uint8Array;
  readonly strippedMetadataCount: number;
} {
  if (input.mimeType === 'image/jpeg') {
    const scrubbed = stripJpegMetadataOnCpu(input.bytes);
    return {
      bytes: scrubbed.bytes,
      strippedMetadataCount: scrubbed.strippedSegments,
    };
  }
  const scrubbed = stripPngMetadataOnCpu(input.bytes);
  return {
    bytes: scrubbed.bytes,
    strippedMetadataCount: scrubbed.strippedChunks,
  };
}
