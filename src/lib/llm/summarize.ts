import type { ExtractedContent, ModelProfile, PromptTemplate, StreamEvent, TokenUsage, UiLanguage } from '../../shared/types';
import { promptUrl } from '../../shared/url';
import { feedback, translator } from '../../shared/i18n';
import { inputBudget, promptLanguage, streamLLM } from './index';
import type { StreamRequest } from './types';

const MAX_ROUNDS = 5;

interface SummaryRequest {
  profile: ModelProfile;
  template: PromptTemplate;
  outputLanguage: string;
  uiLanguage?: UiLanguage;
  title: string;
  url?: string;
  sourceType?: ExtractedContent['sourceType'];
  content: string;
  signal: AbortSignal;
}

function messages({ template, title, url, sourceType, content, outputLanguage, uiLanguage }: SummaryRequest): StreamRequest['messages'] {
  const tr = translator(uiLanguage);
  const language = promptLanguage(outputLanguage, uiLanguage);
  const fields = { title, url: promptUrl(url), sourceType: tr(sourceType ?? 'webpage'), content, language };
  const render = (prompt: string) => prompt.replace(/\{\{(title|url|sourceType|content|language)\}\}/g,
    (_, key: keyof typeof fields) => fields[key]);
  const { systemPrompt, userPromptTemplate } = template;
  const append = systemPrompt.includes('{{content}}') || userPromptTemplate.includes('{{content}}') ? '' : `\n\n${content}`;
  return [
    { role: 'system', content: `${render(systemPrompt)}\n${tr('outputPrompt', language)}` },
    { role: 'user', content: render(userPromptTemplate) + append },
  ];
}

function size(prompt: StreamRequest['messages']) {
  return prompt.reduce((length, m) => length + m.content.length, 0);
}

const timestamp = /\[\d{2}:\d{2}(?::\d{2})?\]/g;

function split(text: string, limit: number): string[] {
  const chunks: string[] = [];
  const overlap = Math.min(200, Math.floor(limit / 12));
  let start = 0;
  let context = '';
  let lastTime = '';
  while (start < text.length) {
    let end = Math.min(start + limit - context.length, text.length);
    if (end < text.length) {
      // Look ahead far enough to detect a timestamp straddling the character limit.
      const times = Array.from(text.slice(start, end + 10).matchAll(timestamp));
      const next = times.findLast(t => t.index > 0 && start + t.index <= end);
      const boundary = next ? start + next.index : text.lastIndexOf('\n', end - 1) + 1;
      if (boundary > start) end = boundary;
      if (end - 1 > start && /[\uD800-\uDBFF]/.test(text[end - 1]!)) end--;
    }
    const part = text.slice(start, end);
    chunks.push(context + part);
    start = end;
    const mark = Array.from(part.matchAll(timestamp)).at(-1);
    if (mark) lastTime = mark[0];
    const tail = mark ? part.slice(mark.index + mark[0].length) : part;
    context = lastTime + tail.slice(-overlap).replace(/^[\uDC00-\uDFFF]/, '');
  }
  return chunks;
}

function withTimeRange(chunk: string, summary: string, uiLanguage?: UiLanguage) {
  const times = chunk.match(timestamp);
  if (!times) return summary;
  const range = times.length > 1 ? translator(uiLanguage)('timeRange', times[0]!, times.at(-1)!) : times[0];
  return `${range} ${summary}`;
}

function accumulate(total: TokenUsage, usage: TokenUsage) {
  for (const key of ['inputTokens', 'outputTokens', 'thinkingTokens', 'totalTokens'] as const) {
    const count = usage[key];
    if (count != null) total[key] = (total[key] ?? 0) + count;
  }
}

export async function* summarize(request: SummaryRequest): AsyncGenerator<StreamEvent> {
  const { profile, signal, content, outputLanguage, title, uiLanguage } = request;
  const tr = translator(uiLanguage);
  if (signal.aborted) return;
  const budget = inputBudget(profile.maxContextChars);
  const direct = messages(request);
  if (size(direct) <= budget) {
    yield* streamLLM({ profile, signal, uiLanguage, messages: direct });
    return;
  }

  const mapSystem = tr('mapPrompt', title, promptLanguage(outputLanguage, uiLanguage));
  const limit = budget - mapSystem.length;
  const reduce = (text: string) => messages({ ...request, content: `${tr('reducePrompt')}\n${text}` });
  if (limit < 32 || size(reduce('')) >= budget) {
    yield { type: 'error', ...feedback(uiLanguage, { key: 'smallContext' }) };
    return;
  }

  const usage: TokenUsage = {};
  let material = content;
  let final: StreamRequest['messages'];
  for (let round = 1; ; round++) {
    const chunks = split(material, limit);
    const chunkSummaries: string[] = [];
    for (const [i, chunk] of chunks.entries()) {
      if (signal.aborted) return;
      yield { type: 'progress', ...feedback(uiLanguage, round === 1
        ? { key: 'mapProgress', values: [i + 1, chunks.length] }
        : { key: 'reduceProgress', values: [round, i + 1, chunks.length] }) };
      let summary = '';
      for await (const event of streamLLM({
        profile, signal, uiLanguage, messages: [{ role: 'system', content: mapSystem }, { role: 'user', content: chunk }],
      })) {
        if (signal.aborted) return;
        if (event.type === 'error') {
          yield event;
          return;
        }
        if (event.type === 'usage') accumulate(usage, event.usage);
        if (event.type === 'text_delta') summary += event.text;
      }
      if (signal.aborted) return;
      chunkSummaries.push(withTimeRange(chunk, summary, uiLanguage));
    }
    if (round === 1) yield { type: 'chunk_summaries', chunkSummaries };
    if (signal.aborted) return;
    const combined = chunkSummaries.join('\n\n');
    final = reduce(combined);
    if (size(final) <= budget) break;
    if (round >= MAX_ROUNDS) {
      yield { type: 'error', ...feedback(uiLanguage, { key: 'roundsExceeded', values: [MAX_ROUNDS] }) };
      return;
    }
    if (combined.length >= material.length) {
      yield { type: 'error', ...feedback(uiLanguage, { key: 'compressionFailed' }) };
      return;
    }
    material = combined;
  }
  yield { type: 'progress', ...feedback(uiLanguage, { key: 'finalProgress' }) };
  for await (const event of streamLLM({ profile, signal, uiLanguage, messages: final })) {
    if (signal.aborted) return;
    if (event.type === 'usage') {
      accumulate(usage, event.usage);
      continue;
    }
    if (event.type === 'done' && Object.keys(usage).length) yield { type: 'usage', usage };
    yield event;
  }
}
