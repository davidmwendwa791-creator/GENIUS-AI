let memoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export class StreamInterruptedError extends Error {
  hasPartialContent: boolean;
  constructor(message: string, hasPartialContent = false) {
    super(message);
    this.name = 'StreamInterruptedError';
    this.hasPartialContent = hasPartialContent;
  }
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export interface StreamChunkPayload {
  text?: string;
  sources?: Array<{ title: string; uri: string }>;
  model?: string;
  done?: boolean;
  finishReason?: string;
  truncated?: boolean;
  error?: string;
}

export async function streamChatRequest(
  payload: Record<string, unknown>,
  onChunk: (data: StreamChunkPayload) => void,
  signal?: AbortSignal,
  connectTimeoutMs = 45000,
  chunkIdleTimeoutMs = 45000
): Promise<{ finishReason: string; truncated: boolean }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }

  const timeoutController = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => timeoutController.abort();
  if (signal) {
    if (signal.aborted) {
      timeoutController.abort();
    } else {
      signal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  const connectTimer = setTimeout(() => {
    timedOut = true;
    timeoutController.abort();
  }, connectTimeoutMs);

  let res: Response;
  try {
    res = await fetch('/api/chat/stream', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: timeoutController.signal,
    });
  } catch (err) {
    clearTimeout(connectTimer);
    if (signal) signal.removeEventListener('abort', onExternalAbort);
    if (timedOut) {
      throw new Error('GENIUS AI took too long to connect. Please try again.');
    }
    throw err;
  }

  clearTimeout(connectTimer);

  if (!res.ok) {
    if (signal) signal.removeEventListener('abort', onExternalAbort);
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(errBody.error || `Chat request failed (${res.status})`);
  }

  const reader = res.body?.getReader();
  if (!reader) {
    if (signal) signal.removeEventListener('abort', onExternalAbort);
    throw new Error('Streaming response unavailable.');
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let receivedDone = false;
  let receivedAnyText = false;
  let finalFinishReason = 'STOP';
  let finalTruncated = false;

  const processBlock = (block: string) => {
    const dataLine = block
      .split('\n')
      .find((l) => l.startsWith('data: '));
    if (!dataLine) return;
    const jsonStr = dataLine.slice(6).trim();
    if (!jsonStr) return;
    let parsed: StreamChunkPayload;
    try {
      parsed = JSON.parse(jsonStr);
    } catch {
      return;
    }
    if (parsed.error) {
      throw new Error(parsed.error);
    }
    if (parsed.text) {
      receivedAnyText = true;
    }
    if (parsed.done) {
      receivedDone = true;
      finalFinishReason = parsed.finishReason || 'STOP';
      finalTruncated = Boolean(parsed.truncated);
    }
    onChunk(parsed);
  };

  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  const resetIdleTimer = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      timedOut = true;
      timeoutController.abort();
    }, chunkIdleTimeoutMs);
  };

  try {
    resetIdleTimer();
    while (true) {
      const { done, value } = await reader.read();
      resetIdleTimer();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n\n');
      buffer = lines.pop() || '';
      for (const block of lines) {
        processBlock(block);
      }
    }
    if (buffer.trim()) {
      processBlock(buffer);
    }

    if (!receivedDone) {
      throw new StreamInterruptedError(
        'Connection was interrupted before the response finished.',
        receivedAnyText
      );
    }

    return { finishReason: finalFinishReason, truncated: finalTruncated };
  } catch (err) {
    if ((err as Error).name === 'AbortError' && timedOut) {
      throw new StreamInterruptedError(
        'Response stream timed out before completing.',
        receivedAnyText
      );
    }
    throw err;
  } finally {
    if (idleTimer) clearTimeout(idleTimer);
    if (signal) signal.removeEventListener('abort', onExternalAbort);
    reader.releaseLock();
  }
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
