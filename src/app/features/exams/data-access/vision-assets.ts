const hashes = {
  'ort-wasm-simd-threaded.wasm': '4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d',
  'reader-v5.onnx': '7888113072263cb471b93f66dd5e2ad70548dc526fa1ace760d0d973dd121498',
  'detector-v6.onnx': '193bab7a04fca699a6c82e6abb5b81bdb28177f0abd4062552b04908dafb19f8',
  'latin-v5.json': '83e8ad2da35f8895967a3dbffe8623d6da493b46c67b4edb5957b687b14cbdfa',
};

// Cache only public binaries. One slot per file also bounds storage across
// releases. Never trust a slot until its bytes match this worker's build.
const CACHE_NAME = 'magnalia-vision-v1';

async function verified(response: Response, expected: string): Promise<ArrayBuffer | null> {
  if (!response.ok) return null;
  const bytes = await response.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const actual = Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
  return actual === expected ? bytes : null;
}

export async function loadVisionAsset(
  base: string,
  name: keyof typeof hashes,
): Promise<ArrayBuffer> {
  const expected = hashes[name];
  const url = new URL(expected.slice(0, 16) + '/' + name, base);
  if (url.origin !== self.location.origin) throw new Error('Invalid asset origin');
  const slot = new URL(name, base).href;
  let cache: Cache | undefined;
  try {
    cache = await self.caches.open(CACHE_NAME);
    const stored = await cache.match(slot);
    if (stored) {
      const bytes = await verified(stored, expected);
      if (bytes) return bytes;
    }
  } catch {
    // Private browsing and restricted storage must still allow inference.
  }
  const response = await fetch(url, {
    mode: 'same-origin',
    redirect: 'error',
    credentials: 'omit',
  });
  const bytes = await verified(response, expected);
  if (!bytes) throw new Error('Invalid vision asset');
  if (cache) {
    try {
      await cache.put(slot, new Response(bytes));
    } catch {
      // A full cache must not block the current capture or an application update.
    }
  }
  return bytes;
}
