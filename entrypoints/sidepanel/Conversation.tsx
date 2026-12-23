import { Send, Square, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { clearMessages, listMessages } from '../../src/shared/history';
import { useLanguage } from '../../src/shared/useSettings';
import type { MessageKey } from '../../src/shared/i18n';
import { useStream } from './useStream';
import type { ChatMessage, SummaryRecord } from '../../src/shared/types';
import { SummaryBody, type Body } from './SummaryBody';

export function Conversation({ record, profileId, target, onBusy, onMessages }: {
  record: SummaryRecord; profileId: string; target?: Body['target'];
  onBusy?: (busy: boolean) => void; onMessages?: (messages: ChatMessage[]) => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>();
  const [draft, setDraft] = useState('');
  const [question, setQuestion] = useState('');
  const { tr } = useLanguage();
  const [error, setError] = useState<MessageKey | ''>('');
  const [clearing, setClearing] = useState(false);
  const stream = useStream();
  const running = stream.status === 'running';
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let active = true;
    setMessages(undefined);
    void listMessages(record.id).then(rows => {
      if (active) setMessages(rows);
    }, () => { if (active) setError('chatFailed'); });
    return () => { active = false; };
  }, [record.id]);
  useEffect(() => { onMessages?.(messages ?? []); }, [onMessages, messages]);
  useEffect(() => { onBusy?.(running || clearing); }, [onBusy, running, clearing]);
  useEffect(() => {
    if (question || stream.status === 'done') end.current?.scrollIntoView?.({ block: 'end' });
  }, [question, stream.text, stream.status]);

  function ask(text: string) {
    if (!text.trim() || running || clearing) return;
    setQuestion(text.trim());
    setDraft('');
    stream.start({ type: 'chat', recordId: record.id, profileId, question: text.trim() }, ({ turn }) => {
      setMessages(previous => [...previous ?? [], ...turn ?? []]);
      setQuestion('');
    });
  }
  async function clear() {
    setClearing(true);
    try {
      await clearMessages(record.id);
      setMessages([]);
      setQuestion('');
      setError('');
    } catch {
      setError('clearFailed');
    } finally {
      setClearing(false);
    }
  }
  if (!messages) return error ? <p role="alert">{tr(error)}</p> : null;
  return <>
    {error && <p role="alert">{tr(error)}</p>}
    {(messages.length > 0 || question) && <section className="conversation">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">{tr('conversation')}</h3>
        {!!messages.length && <button className="ghost" disabled={running || clearing} onClick={() => void clear()}>
          <Trash2 size={14} />{tr('clearChat')}</button>}
      </div>
      {messages.map(m => <div key={m.id} className="mt-3">
        {m.role === 'user' ? <p className="question">{m.content}</p> : <>
          <strong className="accent text-xs">{m.modelId}</strong>
          <SummaryBody summaryMarkdown={m.content} thinkingText={m.thinkingText} usage={m.usage} target={target} />
        </>}
      </div>)}
      {question && <>
        <p className="question">{question}</p>
        <SummaryBody summaryMarkdown={stream.text} thinkingText={stream.thinking} usage={stream.usage} target={target} />
        {running && !stream.text && <p className="muted mt-2" role="status">{tr('answering')}</p>}
        {stream.status === 'stopped' && <p className="muted mt-2" role="status">{tr('stopped')}</p>}
        {stream.error && <p role="alert">{stream.error}</p>}
        {!running && <button className="ghost mt-2" onClick={() => ask(question)}>{tr('retryChat')}</button>}
      </>}
    </section>}
    <form className="composer" onSubmit={e => { e.preventDefault(); ask(draft); }}>
      <textarea aria-label={tr('question')} placeholder={tr('ask')} rows={2} value={draft}
        onChange={e => setDraft(e.target.value)} onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            ask(draft);
          }
        }} />
      {running ? <button type="button" className="secondary" title={tr('stop')} aria-label={tr('stop')}
        onClick={stream.stop}><Square size={16} fill="currentColor" /></button>
        : <button type="submit" className="primary" title={tr('send')} aria-label={tr('send')}
          disabled={!draft.trim() || clearing}><Send size={17} /></button>}
    </form>
    <div ref={end} />
  </>;
}
