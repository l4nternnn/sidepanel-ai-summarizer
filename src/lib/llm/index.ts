import { streamAnthropic } from './anthropic';
import { streamGemini } from './gemini';
import { streamOpenAI } from './openai';
import type { StreamAdapter } from './types';
import { outputLanguages, translator } from '../../shared/i18n';
import type { ConnectionResult, ModelProfile, UiLanguage } from '../../shared/types';
import { resolveProfile } from '../../shared/profiles';

export function promptLanguage(language: string, uiLanguage?: UiLanguage) {
  const tr = translator(uiLanguage);
  const label = outputLanguages.find(([value]) => value === language)?.[1];
  if (label === 'followSource') return tr('sourceLanguage');
  return uiLanguage === 'en' && label ? tr(label) : language;
}

export function inputBudget(maxContextChars: number) {
  return maxContextChars - Math.min(4096, Math.ceil(maxContextChars / 5));
}

export const streamLLM: StreamAdapter = request => {
  switch (request.profile.protocol) {
    case 'anthropic': return streamAnthropic(request);
    case 'gemini': return streamGemini(request);
    case 'openai-compatible': return streamOpenAI(request);
    default: throw new Error(translator(request.uiLanguage)('unsupportedProtocol'));
  }
};

export async function testConnection(input: ModelProfile, signal = AbortSignal.timeout(20_000)): Promise<ConnectionResult> {
  const profile = resolveProfile(input);
  if (typeof profile === 'string') return { ok: false, notice: { key: profile } };
  const start = performance.now();
  for await (const event of streamLLM({
    profile: { ...profile, thinkingEnabled: false, includeUsage: false }, signal,
    maxOutputTokens: 16, messages: [{ role: 'user', content: 'Reply OK' }], uiLanguage: 'en',
  })) {
    if (signal.aborted) break;
    if (event.type === 'error') return { ok: false, notice: event.notice ?? { key: 'upstreamError' } };
    if (event.type === 'text_delta' || event.type === 'thinking_delta') {
      return { ok: true, latencyMs: Math.round(performance.now() - start) };
    }
  }
  return { ok: false, notice: { key: signal.aborted ? 'probeAborted' : 'emptyStream' } };
}
