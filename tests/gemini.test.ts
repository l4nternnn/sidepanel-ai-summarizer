import { expect, test, vi } from 'vitest';
import { streamLLM } from '../src/lib/llm';

test('Gemini 数组包装的 HTTP 错误按内部状态分类', async () => {
  vi.stubGlobal('fetch', async () => Response.json([{ error: { code: 400, status: 'INVALID_ARGUMENT' } }], { status: 400 }));
  const events = await Array.fromAsync(streamLLM({
    profile: { id: 'g', name: 'Gemini', protocol: 'gemini', apiKey: 'test-only',
      baseUrl: 'https://model.example', model: 'gemini', maxContextChars: 32000 },
    messages: [], signal: AbortSignal.timeout(5000),
  }));
  expect(events).toEqual([{ type: 'error', message: expect.stringMatching(/400.*参数无效/) }]);
});

test.each([
  ['gemini-3.8-flash', 'minimal', true, { includeThoughts: true }],
  ['gemini-4-carbon', 'minimal', true, { includeThoughts: true }],
  ['gemini-3.6-flash', 'minimal', true, { includeThoughts: true, thinkingLevel: 'minimal' }],
  ['gemini-3.5-flash-lite', undefined, true, { includeThoughts: true }],
  ['gemini-2.0-flash', 'high', true, undefined],
  ['gemini-3.8-flash', 'high', false, undefined],
] as const)('Gemini %s 等级 %s 启用 %s，正确映射多轮、分流及自然结束', async (model, thinkingLevel, thinkingEnabled, config) => {
  const http = vi.fn<typeof fetch>().mockResolvedValue(new Response([
    'data: {"candidates":[{"content":{"parts":[{"thought":true,"text":"分析"},{"thoughtSignature":"opaque"}]}}],"usageMetadata":{"promptTokenCount":20,"thoughtsTokenCount":1}}',
    'data: {"candidates":[{"content":{"parts":[{"text":"正文"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":20,"thoughtsTokenCount":3,"candidatesTokenCount":4,"totalTokenCount":27}}',
  ].join('\n\n')));
  vi.stubGlobal('fetch', http);
  const events = await Array.fromAsync(streamLLM({
    profile: {
      id: 'g', name: 'Gemini', protocol: 'gemini', apiKey: 'test-only',
      baseUrl: 'https://model.example/', model, thinkingLevel, thinkingEnabled, maxContextChars: 32000,
    },
    messages: [
      { role: 'system', content: '规则' }, { role: 'user', content: '正文' },
      { role: 'assistant', content: '前文' }, { role: 'user', content: '追问' },
    ],
    signal: new AbortController().signal,
  }));
  const [url, init] = http.mock.calls[0]!;
  expect(url).toBe(`https://model.example/v1beta/models/${model}:streamGenerateContent?alt=sse`);
  expect(init?.method).toBe('POST');
  expect(new Headers(init?.headers).get('x-goog-api-key')).toBe('test-only');
  const body = JSON.parse(String(init?.body));
  expect(body.generationConfig?.thinkingConfig).toEqual(config);
  expect(body.systemInstruction).toEqual({ parts: [{ text: '规则' }] });
  expect(body.contents).toEqual([
    { role: 'user', parts: [{ text: '正文' }] },
    { role: 'model', parts: [{ text: '前文' }] },
    { role: 'user', parts: [{ text: '追问' }] },
  ]);
  expect(events).toEqual([
    { type: 'thinking_delta', text: '分析' }, { type: 'text_delta', text: '正文' },
    { type: 'usage', usage: { inputTokens: 20, outputTokens: 4, thinkingTokens: 3, totalTokens: 27 } },
    { type: 'done' },
  ]);
});
