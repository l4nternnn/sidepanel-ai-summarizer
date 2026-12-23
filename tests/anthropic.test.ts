import { expect, test, vi } from 'vitest';
import { streamLLM } from '../src/lib/llm';
import type { StreamRequest } from '../src/lib/llm/types';

const request: StreamRequest = {
  profile: {
    id: 'a', name: 'Claude', protocol: 'anthropic', apiKey: 'test-only',
    baseUrl: 'https://model.example/proxy/', model: 'claude-sonnet-4-6',
    thinkingEnabled: true, thinkingBudget: 500, maxContextChars: 32000,
  },
  messages: [{ role: 'system', content: '规则' }, { role: 'user', content: '资料' }],
  signal: new AbortController().signal,
};

test('JSON 401 同时提示密钥和组织直连策略', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ error: { type: 'authentication_error' } }, { status: 401 }));
  expect(await Array.fromAsync(streamLLM(request))).toEqual([
    { type: 'error', message: expect.stringMatching(/401.*密钥无效.*组织.*直连/) },
  ]);
});

test('401 提示检查组织直连策略，不回显上游正文', async () => {
  vi.stubGlobal('fetch', async () => new Response('CORS requests are not allowed for this Organization test-only', { status: 401 }));
  const result = await Array.fromAsync(streamLLM(request));
  expect(result).toEqual([{ type: 'error', message: expect.stringMatching(/401.*组织.*直连.*代理/) }]);
  expect(JSON.stringify(result)).not.toContain('test-only');
});

test('Anthropic 原生直连按块读取思考和回答，忽略心跳与签名，归集累计用量', async () => {
  const stream = [
    { type: 'message_start', message: { usage: { input_tokens: 30, output_tokens: 1 } } },
    { type: 'content_block_start', content_block: { type: 'thinking', thinking: '' } },
    { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: '分析' } },
    { type: 'ping' },
    { type: 'content_block_delta', delta: { type: 'signature_delta', signature: 'opaque' } },
    { type: 'content_block_stop' },
    { type: 'content_block_start', content_block: { type: 'text', text: '' } },
    { type: 'content_block_delta', delta: { type: 'text_delta', text: '结论' } },
    { type: 'content_block_stop' },
    { type: 'message_delta', usage: { output_tokens: 12 } },
    { type: 'message_stop' },
    { type: 'error' },
  ].map(chunk => `event: ${chunk.type}\ndata: ${JSON.stringify(chunk)}\n\n`).join('');
  const http = vi.fn<typeof fetch>().mockResolvedValue(new Response(stream));
  vi.stubGlobal('fetch', http);
  expect(await Array.fromAsync(streamLLM(request))).toEqual([
    { type: 'thinking_delta', text: '分析' }, { type: 'text_delta', text: '结论' },
    { type: 'usage', usage: { inputTokens: 30, outputTokens: 12, totalTokens: 42 } }, { type: 'done' },
  ]);
  const [url, init] = http.mock.calls[0]!;
  expect(url).toBe('https://model.example/proxy/v1/messages');
  expect(init?.method).toBe('POST');
  expect(Object.fromEntries(new Headers(init?.headers))).toMatchObject({
    'x-api-key': 'test-only', 'anthropic-version': '2023-06-01',
    'anthropic-dangerous-direct-browser-access': 'true', 'content-type': 'application/json',
  });
  const body = JSON.parse(String(init?.body));
  expect(body).toMatchObject({
    system: '规则', stream: true, messages: [{ role: 'user', content: '资料' }],
    thinking: { type: 'enabled', budget_tokens: 1024 },
  });
  expect(body.max_tokens).toBeGreaterThan(body.thinking.budget_tokens);
});
