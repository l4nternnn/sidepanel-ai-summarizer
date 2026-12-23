import { RotateCcw, Sparkles, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { send } from '../../src/shared/client';
import { useLanguage } from '../../src/shared/useSettings';
import type { MessageKey } from '../../src/shared/i18n';
import { listMessages } from '../../src/shared/history';
import { trackLabel } from '../../src/shared/labels';
import { videoTarget } from '../../src/shared/url';
import { useStream } from './useStream';
import type { ChatMessage, ExtractedContent, PublicSettings, SummaryRecord } from '../../src/shared/types';
import { SummaryBody } from './SummaryBody';
import { ExportActions } from './ExportActions';
import { Conversation } from './Conversation';

export function Summary({ tabId, url, settings, cached, onSaved }: {
  tabId: number; url: string; settings: PublicSettings; cached?: SummaryRecord; onSaved: (record: SummaryRecord) => void;
}) {
  const { language, tr } = useLanguage();
  const editor = useRef<HTMLDetailsElement>(null);
  const video = videoTarget(new URL(url));
  const [record, setRecord] = useState(cached);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatting, setChatting] = useState(false);
  const [confirmation, setConfirmation] = useState<{ input?: ExtractedContent }>();
  const [checking, setChecking] = useState(false);
  const stream = useStream(cached);
  const { text, thinking, usage, progress, chunkSummaries, error, warning, status } = stream;
  const [source, setSource] = useState<ExtractedContent | undefined>(() => cached && ({
    rawUrl: url, normalizedUrl: cached.normalizedUrl, title: cached.title, sourceType: cached.sourceType,
    text: cached.extractedText, charCount: cached.extractedText.length,
    extractionMethod: cached.activeTrackInfo ? 'subtitle' : 'manual', activeTrackId: cached.activeTrackInfo?.id,
  }));
  const tracks = source?.tracks ?? cached?.trackOptions ?? (cached?.activeTrackInfo ? [cached.activeTrackInfo] : []);
  const [loading, setLoading] = useState(Boolean(video && !cached));
  const [previewError, setPreviewError] = useState<MessageKey | ''>('');
  const [resultTrack, setResultTrack] = useState(cached?.activeTrackInfo);

  useEffect(() => {
    if (video && !cached) void preview();
  }, []);

  async function preview(trackId?: string) {
    setLoading(true);
    setPreviewError('');
    try {
      const result = await send({ type: 'preview', tabId, url, trackId });
      if ('error' in result) setPreviewError(result.errorKey);
      else setSource(result.page);
    } catch {
      setPreviewError('previewFailed');
    } finally {
      setLoading(false);
    }
  }

  async function requestStart(input = source) {
    if (record) {
      setChecking(true);
      try {
        if ((await listMessages(record.id)).length) return setConfirmation({ input });
      } catch {
        return setPreviewError('checkChatFailed');
      } finally {
        setChecking(false);
      }
    }
    start(input);
  }

  function start(input = source) {
    setConfirmation(undefined);
    setChatMessages([]);
    stream.start({
      type: 'start', tabId, url, source: input, trackOptions: input?.tracks ? undefined : tracks,
      profileId: settings.activeProfileId, templateId: settings.activeTemplateId,
    }, event => {
      setResultTrack(event.record?.activeTrackInfo ?? tracks.find(t => t.id === input?.activeTrackId));
      if (event.record) {
        setRecord(event.record);
        onSaved(event.record);
      }
    });
  }

  const running = status === 'running';
  const locked = running || chatting || checking || !!confirmation;
  const previous = record && (error || status === 'stopped') ? record : undefined;
  const displayedTrack = previous ? previous.activeTrackInfo : !running && text ? resultTrack : undefined;
  return (
    <>
      <div className="muted flex items-center gap-2 text-xs">
        {loading && video ? <span>{tr('readingSubtitles')}</span>
          : status === 'cached' ? <span className="accent">{tr('cached')}</span>
          : status === 'idle' && !error ? <span>{tr('idle')}</span> : null}
        {video && <button className="ghost ml-auto px-1.5 text-xs" title={tr('reloadSubtitles')} disabled={loading || locked}
          onClick={() => void preview()}><RotateCcw size={13} />{tr('reloadSubtitles')}</button>}
      </div>
      {video && tracks.length > 0 && <label className="mt-2 text-xs">{tr('track')}
        <select aria-label={tr('track')} disabled={loading || locked || (tracks.length === 1 && !!source?.activeTrackId)}
          value={source?.activeTrackId ?? ''} onChange={e => void preview(e.target.value)}>
          {!source?.activeTrackId && <option disabled value="">{tr('selectTrack')}</option>}
          {tracks.map(t => <option key={t.id} value={t.id}>{trackLabel(t, language)}</option>)}
        </select>
      </label>}
      {source?.subtitleNotice && !loading && <div className="mt-2 grid gap-1.5">
        <p className="notice text-sm">{source.subtitleNoticeKey ? tr(source.subtitleNoticeKey) : source.subtitleNotice}</p>
        <button className="primary" disabled={locked} onClick={() => {
          const text = [source.title, source.description].filter(Boolean).join('\n\n');
          const metadata: ExtractedContent = {
            ...source, subtitleNotice: undefined, subtitleNoticeKey: undefined, extractionMethod: 'metadata-fallback', text, charCount: text.length,
          };
          setSource(metadata);
          void requestStart(metadata);
        }}>{tr('metadata')}</button>
        <button className="ghost" disabled={locked} onClick={() => {
          setSource({ ...source, subtitleNotice: undefined, subtitleNoticeKey: undefined, extractionMethod: 'manual', text: '', charCount: 0 });
          editor.current!.open = true;
          editor.current!.querySelector('textarea')?.focus();
        }}>{tr('manual')}</button>
      </div>}
      {previewError && <p role="alert">{tr(previewError)}</p>}
      <details ref={editor} onToggle={e => { if (e.currentTarget.open && !source && !loading) void preview(); }}>
        <summary>{tr('editSource')}</summary>
        {!video && loading && <p role="status">{tr('extracting')}</p>}
        {source && <>
          <textarea aria-label={tr('sourceText')} rows={9} value={source.text} readOnly={locked || loading}
            onChange={e => setSource({
              ...source, subtitleNotice: undefined, subtitleNoticeKey: undefined, text: e.target.value, charCount: e.target.value.length,
              extractionMethod: source.extractionMethod === 'subtitle' ? 'subtitle' : 'manual',
            })} />
          <p className="muted mt-1 text-right text-xs">{tr('chars', source.charCount)}</p>
        </>}
      </details>
      {confirmation ? <div className="confirmation">
        <p>{tr('confirmQuestion')}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <button className="ghost" onClick={() => setConfirmation(undefined)}>{tr('cancel')}</button>
          <button className="secondary" disabled={chatting} onClick={() => start(confirmation.input)}>{tr('confirmSummary')}</button>
        </div>
      </div> : running ? (
        <button className="secondary w-full" onClick={stream.stop}>
          <Square size={14} fill="currentColor" />{tr('stop')}
        </button>
      ) : (
        <button className="primary w-full" disabled={locked || loading || (video ? !source || !!source.subtitleNotice : source && !source.text.trim())}
          onClick={() => void requestStart()}>
          {text ? <RotateCcw size={16} /> : <Sparkles size={16} />}
          {error ? tr('retry') : text || record ? tr('regenerate') : tr('start')}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
      {warning && <p role="alert">{warning}</p>}
      {displayedTrack && displayedTrack.id !== source?.activeTrackId &&
        <p className="muted mt-3 text-xs">{tr('summaryTrack', trackLabel(displayedTrack, language))}</p>}
      {running && !text && <p className="muted mt-4" role="status">{progress || tr('summarizing')}</p>}
      {status === 'stopped' && <p className="muted mt-4" role="status">{tr('stopped')}</p>}
      {record && !running && <ExportActions record={record} messages={chatMessages} />}
      <SummaryBody key={status} summaryMarkdown={text} thinkingText={thinking} usage={usage}
        target={video ? { tabId, url } : undefined}
        chunkSummaries={status === 'done' || status === 'cached' ? chunkSummaries : undefined} {...previous} />
      {record && !running && <Conversation record={record} profileId={settings.activeProfileId}
        target={video ? { tabId, url } : undefined} onBusy={setChatting} onMessages={setChatMessages} />}
    </>
  );
}
