import { expect, test, vi } from 'vitest';
import { streamOpenAI } from '../src/lib/llm/openai';

const request = {
  profile: {
    id: 'local', name: '测试', protocol: 'openai-compatible' as const,
    baseUrl: 'https://model.example/proxy/v1///', apiKey: 'test-only', model: 'demo',
    maxContextChars: 32000,
  },
  messages: [{ role: 'user' as const, content: '正文' }],
  signal: new AbortController().signal,
};

test('推理流按字段优先级分流，省略采样参数并读取空 choices 的用量', async () => {
  const http = vi.fn<typeof fetch>().mockResolvedValue(new Response([
    'data: {"choices":[{"delta":{"reasoning_content":"甲","reasoning":"重复"}}]}',
    'data: {"choices":[{"delta":{"reasoning":"乙","reasoning_details":[{"text":"重复"}]}}]}',
    'data: {"choices":[{"delta":{"reasoning_details":[{"text":"丙"},{"text":"丁"}],"content":"结论"}}]}',
    'data: {"choices":[],"usage":{"prompt_tokens":9,"completion_tokens":8,"completion_tokens_details":{"reasoning_tokens":6},"total_tokens":17}}',
    'data: [DONE]',
  ].join('\n\n')));
  vi.stubGlobal('fetch', http);
  const events = await Array.fromAsync(streamOpenAI({
    ...request, profile: { ...request.profile, omitSamplingParams: true },
  }));
  expect(events).toEqual([
    { type: 'thinking_delta', text: '甲' }, { type: 'thinking_delta', text: '乙' },
    { type: 'thinking_delta', text: '丙丁' }, { type: 'text_delta', text: '结论' },
    { type: 'usage', usage: { inputTokens: 9, outputTokens: 8, thinkingTokens: 6, totalTokens: 17 } },
    { type: 'done' },
  ]);
  const body = JSON.parse(String(http.mock.calls[0]![1]?.body));
  expect(body.stream_options).toEqual({ include_usage: true });
  expect(body).not.toHaveProperty('temperature');
});

test('JSON 400 同时提示参数错误和用量选项', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ error: { type: 'invalid_request_error' } }, { status: 400 }));
  expect(await Array.fromAsync(streamOpenAI(request))).toEqual([
    { type: 'error', message: expect.stringMatching(/400.*参数无效.*用量/) },
  ]);
});

test('不兼容的网关返回 400 后可手动关闭用量选项并启用采样', async () => {
  const http = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response('test-only', { status: 400 }))
    .mockResolvedValueOnce(new Response('data: {"choices":[{"delta":{"content":"成功"}}]}'));
  vi.stubGlobal('fetch', http);
  expect(await Array.fromAsync(streamOpenAI(request))).toEqual([
    { type: 'error', message: expect.stringMatching(/400.*用量/) },
  ]);
  const events = await Array.fromAsync(streamOpenAI({
    ...request, profile: { ...request.profile, includeUsage: false, omitSamplingParams: false },
  }));
  expect(events.at(-1)).toEqual({ type: 'done' });
  const body = JSON.parse(String(http.mock.calls[1]![1]?.body));
  expect(body).not.toHaveProperty('stream_options');
  expect(body.temperature).toEqual(expect.any(Number));
});

test('按兼容协议发送请求，跨 UTF-8 分包实时输出并在 [DONE] 停止', async () => {
  const bytes = new TextEncoder().encode(
    ': keep-alive\r\n\r\ndata: {"choices":[{"delta":{"role":"assistant"}}]}\r\n\r\n' +
    'data: {"choices":[{"delta":{"content":"摘"}}]}\r\n\r\n' +
    'data: {"choices":[{"delta":{"content":"要"}}]}\n\n' +
    'data: [DONE]\n\ndata: {"choices":[{"delta":{"content":"多余"}}]}\n\n',
  );
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(new Response(new ReadableStream({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  })));
  vi.stubGlobal('fetch', fetch);
  expect(await Array.fromAsync(streamOpenAI(request))).toEqual([
    { type: 'text_delta', text: '摘' }, { type: 'text_delta', text: '要' }, { type: 'done' },
  ]);
  const [url, init] = fetch.mock.calls[0]!;
  expect(url).toBe('https://model.example/proxy/v1/chat/completions');
  expect(init?.method).toBe('POST');
  const headers = new Headers(init?.headers);
  expect(headers.get('Authorization')).toBe('Bearer test-only');
  expect(headers.get('Content-Type')).toBe('application/json');
  expect(JSON.parse(String(init?.body))).toMatchObject({
    stream: true, model: 'demo', messages: [{ role: 'user', content: '正文' }],
  });
});

test.each([[401, 'API Key'], [429, '频率'], [500, '服务']] as const)(
  'HTTP %i 返回可读提示且不透传响应正文', async (status, hint) => {
    vi.stubGlobal('fetch', async () => new Response('test-only', { status }));
    const events = await Array.fromAsync(streamOpenAI(request));
    expect(events).toEqual([{ type: 'error', message: expect.stringContaining(hint) }]);
    expect(JSON.stringify(events)).toContain(String(status));
    expect(JSON.stringify(events)).not.toContain('test-only');
  },
);

test('连接失败时只显示安全的网络提示', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('test-only')));
  const events = await Array.fromAsync(streamOpenAI(request));
  expect(events).toEqual([{ type: 'error', message: expect.stringContaining('网络') }]);
  expect(JSON.stringify(events)).not.toContain('test-only');
});

test('首包前中止请求，不产生网络错误或完成事件', async () => {
  const controller = new AbortController();
  const started = Promise.withResolvers<void>();
  vi.stubGlobal('fetch', (_: string, init: RequestInit) => new Promise((_, reject) => {
    init.signal!.addEventListener('abort', () => reject(init.signal!.reason));
    started.resolve();
  }));
  const events = Array.fromAsync(streamOpenAI({ ...request, signal: controller.signal }));
  await started.promise;
  controller.abort();
  expect(await events).toEqual([]);
});
