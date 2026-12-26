import {
  type ImagePreprocessWorkerRequest,
  type ImagePreprocessWorkerResponse,
  preprocessImageBytesOnCpu,
} from './image-preprocessing.cpu';

interface CpuDedicatedWorkerScope {
  addEventListener(
    type: 'message',
    listener: (event: MessageEvent<ImagePreprocessWorkerRequest>) => void,
  ): void;
  postMessage(
    message: ImagePreprocessWorkerResponse,
    transfer?: Transferable[],
  ): void;
}

export function handleCpuPreprocessWorkerMessage(
  request: ImagePreprocessWorkerRequest,
  reply: (
    response: ImagePreprocessWorkerResponse,
    transfer?: Transferable[],
  ) => void,
): void {
  try {
    const inputBytes = new Uint8Array(request.buffer);
    const result = preprocessImageBytesOnCpu({
      bytes: inputBytes,
      mimeType: request.mimeType,
    });
    const outCopy = new Uint8Array(result.bytes.byteLength);
    outCopy.set(result.bytes);
    reply(
      {
        id: request.id,
        ok: true,
        buffer: outCopy.buffer,
        strippedMetadataCount: result.strippedMetadataCount,
      },
      [outCopy.buffer],
    );
  } catch (error) {
    reply({
      id: request.id,
      ok: false,
      reason:
        error instanceof Error
          ? error.message
          : 'Error en preprocesamiento CPU.',
    });
  }
}

const isDedicatedWorkerRuntime =
  typeof globalThis !== 'undefined' &&
  'WorkerGlobalScope' in globalThis &&
  typeof globalThis.postMessage === 'function';

if (isDedicatedWorkerRuntime) {
  const scope = globalThis as unknown as CpuDedicatedWorkerScope;
  scope.addEventListener('message', (event) => {
    handleCpuPreprocessWorkerMessage(event.data, (response, transfer) => {
      scope.postMessage(response, transfer);
    });
  });
}
