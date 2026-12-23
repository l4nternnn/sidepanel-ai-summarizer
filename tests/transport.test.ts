import { expect, test, vi } from 'vitest';
import { streamLLM, testConnection } from '../src/lib/llm';
import type { ModelProfile } from '../src/shared/types';

const profile: ModelProfile = {
  id: 'demo', name: 'Demo', protocol: 'openai-compatible', baseUrl: 'https://example.com/v1',
  apiKey: 'private-test', model: 'demo', maxContextChars: 64000,
};

test.each([
  ['openai-compatible', { choices: [{ delta: { content: 'OK' } }] }],
  ['anthropic', { type: 'content_block_delta', delta: { type: 'text_delta', text: 'OK' } }],
  ['gemini', { candidates: [{ content: { parts: [{ text: 'OK' }] } }] }],
] as const)('%s 连接测试限制输出、拒绝重定向并返回延迟', async (protocol, chunk) => {
  const http = vi.fn<typeof fetch>().mockResolvedValue(new Response(`data: ${JSON.stringify(chunk)}\n\n`));
  vi.stubGlobal('fetch', http);
  const result = await testConnection({ ...profile, protocol, thinkingEnabled: true });
  expect(result.ok && result.latencyMs >= 0).toBe(true);
  const init = http.mock.calls[0]![1]!;
  expect(init.redirect).toBe('error');
  const body = JSON.parse(String(init.body));
  expect(body.max_tokens ?? body.generationConfig?.maxOutputTokens).toBeLessThanOrEqual(16);
});

test('仅连接测试接受只有思考内容的流', async () => {
  vi.stubGlobal('fetch', async () => new Response('data: {"choices":[{"delta":{"reasoning_content":"分析"}}]}\n\ndata: [DONE]'));
  expect(await testConnection(profile)).toMatchObject({ ok: true });
  const events = await Array.fromAsync(streamLLM({ profile, messages: [], signal: AbortSignal.timeout(5000), uiLanguage: 'en' }));
  expect(events).toMatchObject([{ type: 'thinking_delta' }, { type: 'error', notice: { key: 'emptyStream' } }]);
});

test('连接测试可中止，失败不泄露异常和响应', async () => {
  const controller = new AbortController();
  const http = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({
    error: { code: 'model_not_found', message: 'private-test' },
  }, { status: 404 })).mockImplementationOnce(async (_, init) => new Promise((_, reject) => {
    init?.signal?.addEventListener('abort', () => reject(new Error('private-test')));
  }));
  vi.stubGlobal('fetch', http);
  expect(await testConnection(profile)).toEqual({ ok: false, notice: { key: 'modelNotFound', status: 404 } });
  const pending = testConnection(profile, controller.signal);
  controller.abort();
  expect(await pending).toEqual({ ok: false, notice: { key: 'probeAborted' } });
});

test.each(['openai-compatible', 'anthropic', 'gemini'] as const)('%s 空密钥不发送认证头', async protocol => {
  const http = vi.fn<typeof fetch>().mockResolvedValue(new Response('data: [DONE]'));
  vi.stubGlobal('fetch', http);
  await Array.fromAsync(streamLLM({
    profile: { ...profile, protocol, apiKey: '' }, messages: [], signal: AbortSignal.timeout(5000),
  }));
  const headers = new Headers(http.mock.calls[0]![1]?.headers);
  for (const key of ['authorization', 'x-api-key', 'x-goog-api-key']) expect(headers.has(key)).toBe(false);
});

test.each([
  ['openai-compatible', 'code', 'context_length_exceeded', /上下文/, /context/i],
  ['openai-compatible', 'code', 'model_not_found', /模型不存在/, /model not found/i],
  ['openai-compatible', 'type', 'insufficient_quota', /余额/, /billing/i],
  ['openai-compatible', 'code', 'invalid_api_key', /密钥无效/, /invalid API key/i],
  ['anthropic', 'type', 'overloaded_error', /过载/, /overloaded/i],
  ['anthropic', 'type', 'authentication_error', /密钥无效/, /invalid API key/i],
  ['anthropic', 'type', 'permission_error', /权限不足/, /permission/i],
  ['gemini', 'status', 'RESOURCE_EXHAUSTED', /频率/, /rate limit/i],
  ['gemini', 'status', 'NOT_FOUND', /模型不存在/, /model not found/i],
  ['gemini', 'status', 'INVALID_ARGUMENT', /参数/, /parameter/i],
  ['gemini', 'status', 'UNAVAILABLE', /过载/, /overloaded/i],
  ['gemini', 'status', 'PERMISSION_DENIED', /权限不足/, /permission/i],
  ['gemini', 'status', 'UNAUTHENTICATED', /密钥无效/, /invalid API key/i],
  ['openai-compatible', 'code', 'constructor', /请求失败/, /model service returned/i],
] as const)('%s HTTP 和 SSE 错误仅显示安全提示：%s %s', async (protocol, field, code, zh, en) => {
  const payload = JSON.stringify({ error: { [field]: code, message: 'private-test raw body' } });
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(new Response(payload, { status: 400, headers: { 'x-error': 'private-test' } }))
    .mockResolvedValueOnce(new Response(`event: error\ndata: ${payload}\n\n`)));
  for (const [uiLanguage, hint] of [['zh-CN', zh], ['en', en]] as const) {
    const events = await Array.fromAsync(streamLLM({
      profile: { ...profile, protocol }, messages: [], signal: AbortSignal.timeout(5000), uiLanguage,
    }));
    expect(events).toMatchObject([{ type: 'error', message: expect.stringMatching(hint) }]);
    expect(JSON.stringify(events)).not.toMatch(/private-test|raw body|constructor/);
  }
});
