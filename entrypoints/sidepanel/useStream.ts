import { useEffect, useRef, useState } from 'react';
import type { Browser } from 'wxt/browser';
import { connectStream } from '../../src/shared/client';
import { formatNotice, type Notice } from '../../src/shared/i18n';
import { useLanguage } from '../../src/shared/useSettings';
import type { PanelEvent, PanelRequest, SummaryRecord, TokenUsage } from '../../src/shared/types';

export function useStream(cached?: SummaryRecord) {
  const task = useRef<Browser.runtime.Port | null>(null);
  const [text, setText] = useState(cached?.summaryMarkdown ?? '');
  const [thinking, setThinking] = useState(cached?.thinkingText ?? '');
  const [usage, setUsage] = useState<TokenUsage | undefined>(cached?.usage);
  const { language } = useLanguage();
  const [progress, setProgress] = useState<Notice>();
  const [chunkSummaries, setChunkSummaries] = useState(cached?.chunkSummaries ?? []);
  const [error, setError] = useState<Notice>();
  const [warning, setWarning] = useState<Notice>();
  const [status, setStatus] = useState<'idle' | 'running' | 'stopped' | 'done' | 'cached'>(cached ? 'cached' : 'idle');

  function disconnect() {
    const port = task.current;
    task.current = null;
    port?.disconnect();
  }
  useEffect(() => disconnect, []);

  function start(request: PanelRequest,
    complete: (event: Extract<PanelEvent, { type: 'done' }>) => void) {
    if (task.current) return;
    setError(undefined);
    setWarning(undefined);
    setText('');
    setThinking('');
    setUsage(undefined);
    setProgress(undefined);
    setChunkSummaries([]);
    setStatus('running');
    function fail(message: Notice) {
      disconnect();
      setStatus('idle');
      setError(message);
    }
    try {
      const port = connectStream();
      task.current = port;
      port.onDisconnect.addListener(() => {
        if (task.current === port) fail({ key: 'disconnected' });
      });
      port.onMessage.addListener((event: PanelEvent) => {
        if (task.current !== port || event.type === 'ping') return;
        if (event.type === 'warning') return setWarning(event.notice);
        if (event.type === 'progress') return setProgress(event.notice);
        if (event.type === 'chunk_summaries') return setChunkSummaries(event.chunkSummaries);
        if (event.type === 'thinking_delta') return setThinking(previous => previous + event.text);
        if (event.type === 'usage') return setUsage(event.usage);
        if (event.type === 'text_delta') return setText(previous => previous + event.text);
        if (event.type === 'error') return fail(event.notice ?? { key: 'upstreamError' });
        disconnect();
        setStatus('done');
        complete(event);
      });
      port.postMessage(request);
    } catch {
      fail({ key: 'reopen' });
    }
  }

  function stop() {
    disconnect();
    setStatus('stopped');
  }
  return {
    start, stop, status, text, thinking, usage, chunkSummaries,
    progress: progress && formatNotice(language, progress),
    error: error && formatNotice(language, error),
    warning: warning && formatNotice(language, warning),
  };
}
