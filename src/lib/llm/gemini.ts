import { streamSSE } from './stream';
import type { StreamAdapter } from './types';

interface Chunk {
  candidates?: { content?: { parts?: { thought?: boolean; text?: string }[] } }[];
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
    totalTokenCount?: number;
  };
}

export const streamGemini: StreamAdapter = ({ profile, messages, signal, uiLanguage, maxOutputTokens }) => {
  const model = profile.model.replace(/^models\//, '');
  const base = profile.baseUrl.replace(/\/+$/, '').replace(/\/v1beta$/, '');
  const thinking = profile.thinkingEnabled && /^gemini-[34][.-]/.test(model);
  const level = profile.thinkingLevel;
  const supported = level === 'minimal' ? /^gemini-3\.(6-flash|5-flash-lite)(-|$)/.test(model)
    : level === 'xhigh' ? /^gemini-4-(neon|hydrogen)(-|$)/.test(model)
    : level === 'low' || level === 'medium' || level === 'high';
  const system = messages.filter(m => m.role === 'system').map(m => ({ text: m.content }));
  return streamSSE<Chunk>({
    url: `${base}/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
    headers: profile.apiKey ? { 'x-goog-api-key': profile.apiKey } : {},
    body: {
      systemInstruction: system.length ? { parts: system } : undefined,
      contents: messages.filter(m => m.role !== 'system').map(m => ({
        role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }],
      })),
      generationConfig: thinking || maxOutputTokens ? {
        maxOutputTokens,
        thinkingConfig: thinking ? { includeThoughts: true, thinkingLevel: supported ? level : undefined } : undefined,
      } : undefined,
    },
    signal, uiLanguage,
    *decode({ candidates, usageMetadata }, usage) {
      for (const part of candidates?.[0]?.content?.parts ?? []) {
        if (typeof part.text !== 'string' || !part.text) continue;
        yield { type: part.thought === true ? 'thinking_delta' : 'text_delta', text: part.text };
      }
      if (usageMetadata) {
        usage.inputTokens = usageMetadata.promptTokenCount ?? usage.inputTokens;
        usage.outputTokens = usageMetadata.candidatesTokenCount ?? usage.outputTokens;
        usage.thinkingTokens = usageMetadata.thoughtsTokenCount ?? usage.thinkingTokens;
        usage.totalTokens = usageMetadata.totalTokenCount ?? usage.totalTokens;
      }
    },
  });
};
