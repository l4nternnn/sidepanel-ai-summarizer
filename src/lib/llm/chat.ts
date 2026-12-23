import type { ChatMessage, ModelProfile, StreamEvent, SummaryRecord, UiLanguage } from '../../shared/types';
import { feedback, translator } from '../../shared/i18n';
import { inputBudget, promptLanguage, streamLLM } from './index';

export async function* chat(profile: ModelProfile, signal: AbortSignal, outputLanguage: string,
  record: SummaryRecord, history: ChatMessage[], question: string, uiLanguage?: UiLanguage): AsyncGenerator<StreamEvent> {
  const tr = translator(uiLanguage);
  const system = tr('chatPrompt', promptLanguage(outputLanguage, uiLanguage));
  const available = inputBudget(profile.maxContextChars) - system.length - question.length;
  const fallback = tr('fallbackPrompt');
  if (available <= fallback.length) {
    yield { type: 'error', ...feedback(uiLanguage, { key: 'longQuestion' }) };
    return;
  }
  const summary = record.summaryMarkdown.slice(0, available - fallback.length);
  let remaining = available - summary.length;
  let start = history.length;
  // Keep the newest turns intact, never an answer detached from its question.
  for (let i = history.length - 1; i >= 0;) {
    const end = i;
    let size = 0;
    do { size += history[i--]!.content.length; } while (i >= 0 && history[i + 1]!.role !== 'user');
    if (size + fallback.length > remaining || history[i + 1]!.role !== 'user') break;
    remaining -= size;
    start = i + 1;
    if (end === 0) break;
  }
  let material = `${tr('sourcePrompt')}\n${record.extractedText}`;
  if (material.length > remaining) {
    material = record.chunkSummaries?.length
      ? `${tr('chunksPrompt')}\n${record.chunkSummaries.join('\n')}`.slice(0, remaining) : fallback;
  }
  yield* streamLLM({ profile, signal, uiLanguage, messages: [
    { role: 'system', content: system },
    { role: 'user', content: material },
    { role: 'assistant', content: summary },
    ...history.slice(start).map(({ role, content }) => ({ role, content })),
    { role: 'user', content: question },
  ] });
}
