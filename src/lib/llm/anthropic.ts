import { streamSSE } from './stream';
import type { StreamAdapter } from './types';

interface Block {
  type: string;
  text?: string;
  thinking?: string;
}

interface Chunk {
  type: string;
  message?: { usage?: { input_tokens?: number } };
  usage?: { output_tokens?: number };
  content_block?: Block;
  delta?: Block;
}

export const streamAnthropic: StreamAdapter = ({ profile, messages, signal, uiLanguage, maxOutputTokens }) => {
  const budget = profile.thinkingEnabled ? Math.max(1024, profile.thinkingBudget ?? 2048) : 0;
  return streamSSE<Chunk>({
    url: `${profile.baseUrl.replace(/\/+$/, '').replace(/\/v1$/, '')}/v1/messages`,
    headers: {
      ...(profile.apiKey && { 'x-api-key': profile.apiKey }),
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: {
      model: profile.model, stream: true, max_tokens: maxOutputTokens ?? budget + 4096,
      thinking: budget ? { type: 'enabled', budget_tokens: budget } : undefined,
      system: messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n'),
      messages: messages.filter(m => m.role !== 'system'),
    },
    signal, uiLanguage,
    hints: { 401: 'anthropicHint' },
    *decode(chunk, usage) {
      if (chunk.type === 'message_start') usage.inputTokens = chunk.message?.usage?.input_tokens;
      if (chunk.type === 'message_delta' && chunk.usage?.output_tokens != null) {
        usage.outputTokens = chunk.usage.output_tokens;
        if (usage.inputTokens != null) usage.totalTokens = usage.inputTokens + usage.outputTokens;
      }
      if (chunk.type === 'message_stop') yield { type: 'done' };
      const block = chunk.type === 'content_block_start' ? chunk.content_block
        : chunk.type === 'content_block_delta' ? chunk.delta : undefined;
      if ((block?.type === 'thinking' || block?.type === 'thinking_delta') && block.thinking) {
        yield { type: 'thinking_delta', text: block.thinking };
      }
      if ((block?.type === 'text' || block?.type === 'text_delta') && block.text) {
        yield { type: 'text_delta', text: block.text };
      }
    },
  });
};
