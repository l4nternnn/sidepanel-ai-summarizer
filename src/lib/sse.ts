export async function* readSSE(body: ReadableStream<Uint8Array>, signal?: AbortSignal) {
  const decoder = new TextDecoder();
  const reader = body.getReader();
  let cancellation: Promise<void> | undefined;
  const abort = () => { cancellation = reader.cancel(signal?.reason); };
  signal?.addEventListener('abort', abort, { once: true });
  let lineBuffer = '';
  let data: string[] = [];
  let event = '';
  try {
    while (!signal?.aborted) {
      const { value, done } = await reader.read();
      lineBuffer += decoder.decode(value, { stream: !done });
      const lines = lineBuffer.split(/\r?\n/);
      lineBuffer = done ? '' : lines.pop()!;
      if (done) lines.push('');
      for (const line of lines) {
        if (line.startsWith('event:')) {
          event = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          data.push(line.slice(5).replace(/^ /, ''));
        } else if (!line) {
          if (data.length) yield { data: data.join('\n'), event };
          event = '';
          data = [];
        }
      }
      if (done) return;
    }
  } finally {
    signal?.removeEventListener('abort', abort);
    // [DONE] can precede the actual close of the HTTP connection.
    try {
      await (cancellation ?? reader.cancel());
    } finally {
      reader.releaseLock();
    }
  }
}
