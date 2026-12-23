import { ArrowLeft, Globe, RotateCcw, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../../src/shared/useSettings';
import { selectionLabel } from '../../src/shared/labels';
import { useStream } from './useStream';
import type { ChatMessage, PendingSelection, PublicSettings, SummaryRecord } from '../../src/shared/types';
import { SummaryBody } from './SummaryBody';
import { ExportActions } from './ExportActions';
import { Conversation } from './Conversation';

export function SelectionSummary({ task, settings, onBack }: {
  task: PendingSelection; settings: PublicSettings; onBack: () => void;
}) {
  const { language, tr } = useLanguage();
  const [record, setRecord] = useState<SummaryRecord>();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const stream = useStream();
  const { text, thinking, usage, progress, chunkSummaries, error, warning, status } = stream;
  const started = useRef(false);

  function start() {
    setMessages([]);
    stream.start({
      type: 'selection', task, profileId: settings.activeProfileId, templateId: settings.activeTemplateId,
    }, event => setRecord(event.record));
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    start();
  }, []);

  const running = status === 'running';
  return (
    <section className="mt-3">
      <div className="flex items-center justify-between gap-2">
        <span className="badge">{tr('selection')}</span>
        <button className="ghost px-2 text-xs" onClick={onBack}><ArrowLeft size={14} />{tr('backPage')}</button>
      </div>
      <h2 className="mt-2 line-clamp-2 text-base font-semibold">{selectionLabel(task.title, language)}</h2>
      {/^https?:\/\//i.test(task.rawUrl) && (
        <a className="accent mt-1 inline-flex max-w-full items-center gap-1.5 text-xs underline" href={task.rawUrl} target="_blank" rel="noreferrer">
          <Globe size={13} className="shrink-0" /><span className="truncate">{task.rawUrl}</span>
        </a>
      )}
      <details>
        <summary>{tr('selectionText', task.text.length)}</summary>
        <p className="muted max-h-48 overflow-auto whitespace-pre-wrap text-xs">{task.text}</p>
      </details>
      {running ? (
        <button className="secondary w-full" onClick={stream.stop}>
          <Square size={14} fill="currentColor" />{tr('stop')}
        </button>
      ) : (error || status === 'stopped') && (
        <button className="primary w-full" onClick={start}>
          <RotateCcw size={15} />{error ? tr('retry') : tr('regenerate')}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      {warning && <p role="alert">{warning}</p>}
      {running && !text && <p className="muted mt-3" role="status">{progress || tr('summarizingSelection')}</p>}
      {status === 'stopped' && <p className="muted mt-3" role="status">{tr('stopped')}</p>}
      {record && !running && <ExportActions record={record} messages={messages} />}
      <SummaryBody key={status} summaryMarkdown={text} thinkingText={thinking} usage={usage}
        chunkSummaries={status === 'done' ? chunkSummaries : undefined} />
      {record && !running && <Conversation record={record} profileId={settings.activeProfileId} onMessages={setMessages} />}
    </section>
  );
}
