/** Webhook payloads are a few kilobytes. Anything near this size is not a billing event. */
export const MAX_WEBHOOK_BODY_BYTES = 1024 * 1024;

/**
 * Reads a request body as text, or returns null if it is larger than `maxBytes`.
 * A declared Content-Length is checked before anything is read; the stream is
 * measured as well, because the header can be absent or wrong.
 */
export async function readTextBody(request: Request, maxBytes: number): Promise<string | null> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > maxBytes) return null;
  if (!request.body) return "";

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
