import { ArrowLeft, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { type Browser } from 'wxt/browser';
import { deleteRecord, listHistory } from '../../src/shared/history';
import { useLanguage } from '../../src/shared/useSettings';
import type { MessageKey } from '../../src/shared/i18n';
import { recordTitle, selectionLabel, trackLabel } from '../../src/shared/labels';
import { profileName } from '../../src/shared/profiles';
import type { ChatMessage, SummaryRecord } from '../../src/shared/types';
import { normalizeUrl, videoTarget } from '../../src/shared/url';
import { SummaryBody } from './SummaryBody';
import { ExportActions } from './ExportActions';
import { Conversation } from './Conversation';

const filters = ['all', 'webpage', 'video', 'selection'] as const;
type Filter = typeof filters[number];

function matchesSource(record: SummaryRecord, filter: Filter) {
  if (filter === 'all') return true;
  if (record.recordType === 'selection') return filter === 'selection';
  return filter === 'video' ? ['youtube', 'bilibili'].includes(record.sourceType) : record.sourceType === filter;
}

export function HistoryView({ tab, profileId }: { tab?: Browser.tabs.Tab | null; profileId: string }) {
  const [records, setRecords] = useState<SummaryRecord[]>();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [detail, setDetail] = useState<SummaryRecord>();
  const [detailMessages, setDetailMessages] = useState<ChatMessage[]>([]);
  const [deleting, setDeleting] = useState('');
  const { language, tr } = useLanguage();
  const [error, setError] = useState<MessageKey | ''>('');
  useEffect(() => {
    void listHistory().then(setRecords, () => setError('historyFailed'));
  }, []);
  async function remove() {
    try {
      await deleteRecord(deleting);
      setRecords(current => current?.filter(r => r.id !== deleting));
      setDeleting('');
      setError('');
    } catch {
      setError('deleteFailed');
    }
  }
  const tabUrl = tab?.url ? URL.parse(tab.url) : null;
  const target = detail && tab?.id != null && tabUrl && videoTarget(tabUrl) &&
    normalizeUrl(tabUrl.href) === detail.normalizedUrl ? { tabId: tab.id, url: tabUrl.href } : undefined;
  if (detail) return <section className="mt-3">
    <button className="accent px-0" onClick={() => { setDetail(undefined); setDetailMessages([]); }}><ArrowLeft size={16} />{tr('backList')}</button>
    <div className="mt-2 flex flex-wrap items-center gap-2">
      {detail.recordType === 'selection' && <span className="badge">{tr('selectionBadge')}</span>}
      <h2 className="text-base font-semibold">{recordTitle(detail, language)}</h2>
    </div>
    {/^https?:\/\//i.test(detail.rawUrl) && (
      <a className="accent text-xs underline" href={detail.rawUrl} target="_blank" rel="noreferrer">{detail.domain}</a>
    )}
    <p className="muted mt-1 text-xs">{new Date(detail.updatedAt).toLocaleString(language)} · {profileName(detail.profileName, language)} · {detail.modelId}</p>
    {detail.activeTrackInfo && <p className="muted text-xs">{tr('subtitles', trackLabel(detail.activeTrackInfo, language))}</p>}
    <details><summary>{tr('source')}</summary><pre className="max-h-64 overflow-auto whitespace-pre-wrap text-xs">{detail.extractedText}</pre></details>
    <ExportActions record={detail} messages={detailMessages} />
    <SummaryBody {...detail} target={target} />
    <Conversation record={detail} profileId={profileId} target={target} onMessages={setDetailMessages} />
  </section>;
  const keyword = query.trim().toLowerCase();
  const matches = records?.filter(r => matchesSource(r, filter) &&
    [recordTitle(r, language), selectionLabel(r.domain, language), r.summaryMarkdown]
    .some(value => value.toLowerCase().includes(keyword)));
  return <section className="mt-3">
    <h2 className="text-base font-semibold">{tr('history')}</h2>
    <input type="search" aria-label={tr('search')} placeholder={tr('searchHint')} value={query}
      onChange={e => { setQuery(e.target.value); setDeleting(''); }} />
    <div role="group" aria-label={tr('sourceType')} className="source-filters mt-2 flex flex-wrap gap-1">
      {filters.map(source => <button type="button" key={source} aria-pressed={source === filter}
        onClick={() => { setFilter(source); setDeleting(''); }}>
        {tr(source === 'selection' ? 'selectionBadge' : source === 'webpage' ? 'filterWebpage' : source)}
      </button>)}
    </div>
    {error && <p role="alert">{tr(error)}</p>}
    {matches?.length === 0 && <p className="muted my-5 text-center">{records?.length ? tr('noMatches') : tr('emptyHistory')}</p>}
    <ul className="history-list">
      {matches?.map(r => <li key={r.id} className="py-3">
        <div className="flex items-start gap-2">
          <button className="min-w-0 flex-1 flex-col items-start gap-1 p-0 text-left" aria-label={recordTitle(r, language)}
            onClick={() => { setDetail(r); setDetailMessages([]); setDeleting(''); }}>
            <div className="flex items-center gap-1.5">
              {r.recordType === 'selection' && <span className="badge">{tr('selectionBadge')}</span>}
              <strong className="accent line-clamp-2">{recordTitle(r, language)}</strong>
            </div>
            <span className="line-clamp-2 text-sm font-normal">{r.summaryMarkdown}</span>
            <span className="muted text-xs">{r.recordType === 'selection' && `${tr('selectionBadge')} · `}{selectionLabel(r.domain, language)} · {new Date(r.updatedAt).toLocaleString(language)}</span>
          </button>
          <button className="icon shrink-0" title={tr('deleteRecord')} aria-label={tr('deleteTitle', recordTitle(r, language))}
            onClick={() => setDeleting(r.id)}><Trash2 size={16} /></button>
        </div>
        {deleting === r.id && <div className="mt-2 flex justify-end gap-2">
          <button className="ghost" onClick={() => setDeleting('')}>{tr('cancel')}</button>
          <button className="secondary" onClick={() => void remove()}>{tr('confirmDelete')}</button>
        </div>}
      </li>)}
    </ul>
  </section>;
}
