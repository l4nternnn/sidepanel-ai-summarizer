import { streamSSE } from './stream';
import type { StreamAdapter } from './types';

interface Chunk {
  choices?: { delta?: {
    content?: string;
    reasoning_content?: string;
    reasoning?: string;
    reasoning_details?: { text?: string }[];
  } }[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    completion_tokens_details?: { reasoning_tokens?: number };
    total_tokens?: number;
  };
}

export const streamOpenAI: StreamAdapter = ({ profile, messages, signal, uiLanguage, maxOutputTokens }) => streamSSE<Chunk>({
  url: `${profile.baseUrl.replace(/\/+$/, '')}/chat/completions`,
  headers: profile.apiKey ? { Authorization: `Bearer ${profile.apiKey}` } : {},
  body: {
    model: profile.model, messages, stream: true, max_tokens: maxOutputTokens,
    stream_options: profile.includeUsage === false ? undefined : { include_usage: true },
    temperature: profile.omitSamplingParams === false ? 0.3 : undefined,
  },
  hints: profile.includeUsage === false ? undefined : { 400: 'usageHint' },
  signal, uiLanguage,
  *decode({ choices, usage }, tokens) {
    const delta = choices?.[0]?.delta;
    const details = delta?.reasoning_details;
    const thinking = delta?.reasoning_content || delta?.reasoning ||
      (Array.isArray(details) && details.map(item => item?.text).join(''));
    if (typeof thinking === 'string' && thinking) yield { type: 'thinking_delta', text: thinking };
    if (typeof delta?.content === 'string' && delta.content) yield { type: 'text_delta', text: delta.content };
    if (usage) {
      tokens.inputTokens = usage.prompt_tokens;
      tokens.outputTokens = usage.completion_tokens;
      tokens.thinkingTokens = usage.completion_tokens_details?.reasoning_tokens;
      tokens.totalTokens = usage.total_tokens;
    }
  },
});
