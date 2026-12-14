/**
 * Copies a browser File into an in-memory File so mobile browsers (Android content:// URIs
 * and iOS file pickers) cannot revoke or truncate the underlying stream during CORS preflight
 * or when clearing the file input.
 */
export async function materializeBrowserFile(file: File): Promise<File> {
  if (typeof file.arrayBuffer !== 'function') {
    return file;
  }
  try {
    const buffer = await file.arrayBuffer();
    return new File([buffer], file.name, {
      type: file.type,
      lastModified: file.lastModified,
    });
  } catch {
    return file;
  }
}
