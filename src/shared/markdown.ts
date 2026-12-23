import type { ChatMessage, SummaryRecord, UiLanguage } from './types';
import { translator } from './i18n';
import { recordTitle } from './labels';

export function markdownFilename(record: SummaryRecord, language: UiLanguage) {
  const date = new Date(record.updatedAt);
  const stamp = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, '0')).join('');
  const clean = recordTitle(record, language).replace(/[<>:"/\\|?*\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim();
  // Bound UTF-8 filename length even for four-byte characters.
  let title = Array.from(clean).slice(0, 60).join('').replace(/^[. ]+|[. ]+$/g, '');
  if (!/[\p{L}\p{N}]/u.test(title)) title = 'summary';
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])\./i.test(title)) title = `_${title}`;
  return `${title}-${stamp}.md`;
}

export function formatSummaryMarkdown(record: SummaryRecord, messages?: ChatMessage[], language: UiLanguage = 'zh-CN') {
  const time = new Date(record.updatedAt).toLocaleString(language);
  const tr = translator(language);
  const lines = [
    `# ${recordTitle(record, language)}`,
    '',
    tr('markdownSource', record.rawUrl),
    tr('markdownTime', time, record.modelId),
    '',
    record.summaryMarkdown.trim(),
  ];
  if (messages?.length) {
    lines.push('', `## ${tr('conversation')}`, '');
    for (const message of messages) {
      lines.push(`${message.role === 'user' ? '**Q:**' : '**A:**'} ${message.content.trim()}`, '');
    }
    lines.pop();
  }
  return lines.join('\n');
}
