/** Server-sent events: how Gemini and OpenAI-style servers stream a reply. */

/** Servers may ignore a streaming request and answer with plain JSON. */
export function isEventStream(res: Response): boolean {
  return (res.headers.get('content-type') ?? '').includes('text/event-stream');
}

/**
 * Call `onData` with each parsed `data:` line. Comments, other fields, the
 * final `[DONE]` and lines that are not JSON are skipped.
 */
export async function readEventStream(
  res: Response,
  onData: (data: unknown) => void,
): Promise<void> {
  if (!res.body) return;
  const line = (text: string) => {
    if (!text.startsWith('data:')) return;
    let data: unknown;
    try {
      data = JSON.parse(text.slice(5));
    } catch {
      return;
    }
    onData(data);
  };
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      lines.forEach(line);
      if (done) break;
    }
    line(buffer);
  } catch (err) {
    // Stop the download; the caller reports the error.
    void reader.cancel().catch(() => undefined);
    throw err;
  }
}
