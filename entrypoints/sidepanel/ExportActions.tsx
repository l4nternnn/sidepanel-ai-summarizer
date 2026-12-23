import { Check, Copy, Download } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatSummaryMarkdown, markdownFilename } from '../../src/shared/markdown';
import { downloadBlob } from '../../src/shared/download';
import { useLanguage } from '../../src/shared/useSettings';
import type { MessageKey } from '../../src/shared/i18n';
import type { ChatMessage, SummaryRecord } from '../../src/shared/types';

export function ExportActions({ record, messages }: { record: SummaryRecord; messages?: ChatMessage[] }) {
  const [copied, setCopied] = useState<'summary' | 'full' | ''>('');
  const { language, tr } = useLanguage();
  const [error, setError] = useState<MessageKey | ''>('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  async function exportText(mode: 'summary' | 'full', download = false) {
    setError('');
    try {
      const content = formatSummaryMarkdown(record, mode === 'full' ? messages : undefined, language);
      if (download) return downloadBlob(new Blob([content], { type: 'text/markdown;charset=utf-8' }),
        markdownFilename(record, language));
      await navigator.clipboard.writeText(content);
      setCopied(mode);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(''), 2000);
    } catch {
      setError(download ? 'markdownFailed' : 'copyFailed');
    }
  }

  return <>
    <div className="copy-bar">
      {(['summary', 'full'] as const).map(mode => {
        const full = mode === 'full';
        if (full && !messages?.length) return null;
        const label = tr(full ? 'downloadFull' : 'downloadMarkdown');
        return <div key={mode} className="flex min-w-0 items-center gap-1">
          <button type="button" className="ghost" onClick={() => void exportText(mode)}>
            {copied === mode ? <Check size={14} /> : <Copy size={14} />}
            {copied === mode ? tr(full ? 'copiedFull' : 'copied') : tr(full ? 'copyFull' : 'copyMarkdown')}
          </button>
          <button type="button" className="icon shrink-0" title={label} aria-label={label}
            onClick={() => void exportText(mode, true)}><Download size={16} /></button>
        </div>;
      })}
    </div>
    {error && <p role="alert">{tr(error)}</p>}
  </>;
}
