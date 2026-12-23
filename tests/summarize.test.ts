import { expect, test, vi } from 'vitest';
import { chat } from '../src/lib/llm/chat';
import { summarize } from '../src/lib/llm/summarize';
import type { StreamEvent } from '../src/shared/types';

function request(content: string, signal = new AbortController().signal) {
  return {
    profile: {
      id: 'p', name: '测试模型', protocol: 'openai-compatible' as const, model: 'demo',
      apiKey: 'test-only', baseUrl: 'https://model.example/v1', maxContextChars: 1000,
    },
    template: {
      id: 't', name: '笔记', systemPrompt: '写结构化笔记', userPromptTemplate: '{{title}}：{{content}}',
      isBuiltIn: false, recommendedFor: 'any' as const,
    },
    outputLanguage: '简体中文', title: '供水', content, signal,
  };
}

function reply(...parts: string[]) {
  return new Response([
    ...parts.map(content => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}`),
    'data: {"choices":[],"usage":{"prompt_tokens":10,"completion_tokens":3,"total_tokens":13}}',
    'data: [DONE]',
  ].join('\n\n'));
}

function captureMessages() {
  const http = vi.fn<typeof fetch>().mockImplementation(async () => reply('OK'));
  vi.stubGlobal('fetch', http);
  return () => JSON.parse(String(http.mock.calls.at(-1)![1]?.body)).messages;
}

test.each(['Map', 'Reduce'])('%s 读取流时中止会取消正在读取的响应，不再请求或报告完成', async stage => {
  const controller = new AbortController();
  const reading = Promise.withResolvers<void>();
  const cancel = vi.fn();
  const http = vi.fn<typeof fetch>();
  if (stage === 'Reduce') http.mockResolvedValueOnce(reply('一')).mockResolvedValueOnce(reply('二'));
  http.mockResolvedValueOnce(new Response(new ReadableStream({
    pull() { reading.resolve(); },
    cancel,
  }, { highWaterMark: 0 })));
  vi.stubGlobal('fetch', http);
  const events = Array.fromAsync(summarize(request('水'.repeat(1100), controller.signal)));
  await reading.promise;
  controller.abort();
  await vi.waitFor(() => expect(cancel).toHaveBeenCalledOnce());
  expect((await events).some(e => e.type === 'done' || e.type === 'error')).toBe(false);
  expect(http).toHaveBeenCalledTimes(stage === 'Map' ? 1 : 3);
  expect(http.mock.calls.every(([, init]) => init?.signal === controller.signal)).toBe(true);
});

test('短文完整直出，不触发分段或额外请求', async () => {
  const http = vi.fn<typeof fetch>().mockResolvedValue(reply('全文', '摘要'));
  vi.stubGlobal('fetch', http);
  const content = '一段正文\n'.repeat(100);
  const events: StreamEvent[] = await Array.fromAsync(summarize(request(content)));
  expect(events.map(e => e.type)).toEqual(['text_delta', 'text_delta', 'usage', 'done']);
  expect(http).toHaveBeenCalledOnce();
  expect(JSON.parse(String(http.mock.calls[0]![1]?.body)).messages[1].content).toBe(`供水：${content}`);
});

test.each([
  ['https://reader:demo@example.org:8443/docs/a?token=private#key', 'https://example.org:8443/docs/a'],
  ['http://example.org?q=private', 'http://example.org/'],
  ['file:///local', ''], ['not a URL', ''], [undefined, ''],
] as const)('模板只发送 HTTP(S) 来源和路径：%s', async (url, expected) => {
  const messages = captureMessages();
  const input = request('正文');
  input.template.userPromptTemplate = '{{url}}|{{sourceType}}|{{content}}';
  await Array.fromAsync(summarize({ ...input, url }));
  expect(messages()[1].content).toBe(`${expected}|网页|正文`);
});

test.each([
  ['webpage', '网页', 'Web page'], ['youtube', 'YouTube 视频', 'YouTube video'],
  ['bilibili', 'B站视频', 'Bilibili video'], ['selection', '划词片段', 'Selected text'],
  [undefined, '网页', 'Web page'],
] as const)('系统提示词按界面语言显示来源且不重复追加正文：%s', async (sourceType, zh, en) => {
  const latest = captureMessages();
  const input = request('正文');
  input.template.systemPrompt = '{{sourceType}}|{{content}}';
  input.template.userPromptTemplate = '{{title}}';
  for (const [uiLanguage, label] of [['zh-CN', zh], ['en', en]] as const) {
    await Array.fromAsync(summarize({ ...input, uiLanguage, sourceType }));
    const messages = latest();
    expect(messages[0].content.split('\n')[0]).toBe(`${label}|正文`);
    expect(messages[1].content).toBe('供水');
  }
});

test('旧模板省略正文变量时自动追加原文，不展开正文内的变量', async () => {
  const messages = captureMessages();
  const input = request('{{url}} $& {{sourceType}}');
  input.template.userPromptTemplate = '{{title}} / {{language}}';
  await Array.fromAsync(summarize({ ...input, url: 'https://example.org/' }));
  expect(messages()[1].content).toBe(`供水 / 简体中文\n\n${input.content}`);
});

test.each([
  ['zh-CN', '以提供的资料和摘要为核心依据回答追问', '明确区分「原文内容」与「原文外补充说明」。输出语言：简体中文。'],
  ['en', 'Answer follow-up questions in Simplified Chinese primarily from the provided source and summary', 'clearly separating what is from the source from outside explanation.'],
] as const)('追问区分资料和外部解释：%s', async (language, start, end) => {
  const latest = captureMessages();
  const input = request('正文');
  await Array.fromAsync(chat(input.profile, input.signal, input.outputLanguage, {
    id: 'r', recordType: 'page', normalizedUrl: '', rawUrl: '', title: input.title, domain: '', sourceType: 'webpage',
    extractedText: input.content, summaryMarkdown: '摘要', profileName: 'demo', modelId: 'demo', templateId: 'brief',
    createdAt: 1, updatedAt: 1,
  }, [], '术语？', language));
  const messages = latest();
  expect(messages[0]).toMatchObject({ role: 'system', content: expect.stringContaining(start) });
  expect(messages[0].content).toContain(end);
});

test('英文长文分段、合并与跟随原文提示覆盖完整请求链', async () => {
  const http = vi.fn<typeof fetch>().mockImplementation(async () => reply('Notes'));
  vi.stubGlobal('fetch', http);
  const input = request('a'.repeat(1100));
  const events = await Array.fromAsync(summarize({
    ...input, uiLanguage: 'en', outputLanguage: '跟随原文', title: 'Article',
    template: { ...input.template, systemPrompt: 'Summarize', userPromptTemplate: '{{title}} {{content}}' },
  }));
  expect(events.filter(e => e.type === 'progress').map(e => e.message)).toEqual([
    'Summarizing section 1/3', 'Summarizing section 2/3', 'Summarizing section 3/3', 'Combining the final summary',
  ]);
  const prompts = http.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).messages);
  expect(prompts[0][0].content).toContain('Preserve key facts, figures, code or commands, caveats, differing viewpoints, and original timestamps');
  expect(prompts.at(-1)[1].content).toContain('Combine these section notes without repetition, preserving logical relationships, caveats, and differing viewpoints');
  for (const [, init] of http.mock.calls) {
    expect(init?.body).toContain('the main language of the source');
    expect(init?.body).not.toMatch(/\p{Script=Han}/u);
  }
  expect(events.at(-1)).toEqual({ type: 'done' });
});

test.each([
  ['openai-compatible', 400, 'test-only', /gateway.*token usage/],
  ['anthropic', 401, 'test-only', /organization.*proxy/],
  ['gemini', 403, 'test-only', /Authentication failed/],
  ['openai-compatible', 503, 'test-only', /unavailable/],
  ['openai-compatible', 200, 'data: invalid', /Invalid streaming data/],
  ['gemini', 200, 'data: [DONE]', /No summary returned/],
  ['anthropic', 200, 'data: {"type":"error","error":"test-only"}', /service returned an error/],
  ['openai-compatible', 0, '', /network and Base URL/],
] as const)('英文流式错误 %s %i %s 不泄露上游详情', async (protocol, status, body, expected) => {
  vi.stubGlobal('fetch', async () => {
    if (!status) throw new TypeError('test-only');
    return new Response(body, { status });
  });
  const input = request('text');
  const events = await Array.fromAsync(summarize({ ...input, uiLanguage: 'en', profile: { ...input.profile, protocol } }));
  expect(events).toMatchObject([{ type: 'error', message: expect.stringMatching(expected) }]);
  expect(JSON.stringify(events)).not.toMatch(/test-only|\p{Script=Han}/u);
});

test('各段要点合计仍超限时继续分层合并，每次载荷有余量，原始中间结果不丢失', async () => {
  const http = vi.fn<typeof fetch>().mockImplementation(async (_, init) => {
    const body = JSON.parse(String(init?.body));
    const text = body.messages[1].content as string;
    if (text.includes('原始')) return reply('概括'.repeat(145) + (text.includes('末尾') ? '终点' : '起点'));
    if (text.includes('概括')) return reply(text.includes('终点') ? '后半' : '前半');
    return reply('最终');
  });
  vi.stubGlobal('fetch', http);
  const events = await Array.fromAsync(summarize(request(['原始' + '水'.repeat(450), '原始' + '河'.repeat(450), '原始' + '海'.repeat(450) + '末尾'].join('\n'))));
  expect(events.at(-1)).toEqual({ type: 'done' });
  expect(events.filter(e => e.type === 'text_delta')).toEqual([{ type: 'text_delta', text: '最终' }]);
  const summaries = events.find(e => e.type === 'chunk_summaries')?.chunkSummaries;
  expect(summaries).toHaveLength(3);
  expect(summaries?.at(-1)).toContain('终点');
  for (const [, init] of http.mock.calls) {
    const body = JSON.parse(String(init?.body));
    expect(body.messages.map((m: { content: string }) => m.content).join('').length).toBeLessThan(1000);
  }
  expect(String(http.mock.calls.at(-1)![1]?.body)).toMatch(/前半.*后半/);
});

test.each([false, true])('分段每轮仅缩短两字，最多提炼五轮（第五轮能放入上下文：%s）', async fits => {
  const http = vi.fn<typeof fetch>();
  for (let round = 1; round <= 5; round++) {
    const part = fits && round === 5 ? '短要点' : '水'.repeat(500 - round);
    http.mockResolvedValueOnce(reply(part)).mockResolvedValueOnce(reply(part));
  }
  http.mockImplementation(async () => reply('最终摘要'));
  vi.stubGlobal('fetch', http);
  const events = await Array.fromAsync(summarize(request('水'.repeat(500) + '\n\n' + '河'.repeat(500))));
  if (fits) {
    expect(events.at(-1)).toEqual({ type: 'done' });
    expect(http).toHaveBeenCalledTimes(11);
  } else {
    expect(events.at(-1)).toMatchObject({ type: 'error', message: expect.stringMatching(/5 轮.*上下文.*模型/) });
    expect(events.some(e => e.type === 'done')).toBe(false);
    expect(http).toHaveBeenCalledTimes(10);
  }
});

test('连续字幕按时间块切分，向合并阶段保留小时与分钟时间戳', async () => {
  const first = '[59:45]' + '前'.repeat(500);
  const second = '[01:00:00]' + '后'.repeat(500);
  const http = vi.fn<typeof fetch>().mockImplementation(async () => reply('要点'));
  vi.stubGlobal('fetch', http);
  const events = await Array.fromAsync(summarize(request(first + second)));
  const prompts = http.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).messages[1].content);
  expect(prompts).toHaveLength(3);
  expect(prompts[0]).toBe(first);
  expect(prompts[1]).toMatch(/^\[59:45\]前+\[01:00:00\]后+$/);
  expect(prompts[1]).toContain(second);
  expect(prompts[2]).toMatch(/\[59:45\].*要点.*\[01:00:00\].*要点/s);
  expect(events.find(e => e.type === 'chunk_summaries')?.chunkSummaries[1]).toContain('[01:00:00]');
});

test('正文连同提示词与输出余量超限时，按段落重叠提炼、保留中间结果，只流出最终摘要并累计用量', async () => {
  const first = '水'.repeat(450) + '第一段末尾';
  const last = '河'.repeat(450) + '第二段末尾';
  const input = request(`${first}\n\n${last}`);
  const http = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(reply('第一段', '要点'))
    .mockResolvedValueOnce(reply('第二段要点'))
    .mockResolvedValueOnce(reply('完整', '结论'));
  vi.stubGlobal('fetch', http);
  const events = await Array.fromAsync(summarize(input));
  expect(events.filter(e => e.type === 'progress').map(e => e.message)).toEqual([
    '内容较长，正在分段提炼 1/2', '内容较长，正在分段提炼 2/2', '正在合并最终摘要',
  ]);
  const prompts = http.mock.calls.map(([, init]) => {
    expect(init?.signal).toBe(input.signal);
    const body = JSON.parse(String(init?.body));
    return body.messages.map((m: { content: string }) => m.content).join('\n');
  });
  expect(prompts).toHaveLength(3);
  expect(prompts[0]).toContain(first);
  expect(prompts[0]).toContain('保留关键事实、数字、代码或命令、限定条件、不同观点与原有时间戳');
  expect(prompts[0]).not.toContain('河');
  expect(prompts[1]).toContain('第一段末尾');
  expect(prompts[1]).toContain(last);
  expect(prompts[2]).toMatch(/写结构化笔记.*第一段要点.*第二段要点/s);
  expect(prompts[2]).toContain('请去重整合，保留逻辑关系、条件差异与不同观点');
  expect(prompts[2]).not.toContain('第二段末尾');
  expect(events).toContainEqual({ type: 'chunk_summaries', chunkSummaries: ['第一段要点', '第二段要点'] });
  expect(events.filter(e => e.type === 'text_delta')).toEqual([
    { type: 'text_delta', text: '完整' }, { type: 'text_delta', text: '结论' },
  ]);
  expect(events.slice(-2)).toEqual([
    { type: 'usage', usage: { inputTokens: 30, outputTokens: 9, totalTokens: 39 } }, { type: 'done' },
  ]);
});

test('孤立高代理字符紧邻换行边界不会死循环，且跟随原文在分段阶段一致映射', async () => {
  const input = { ...request(`\uD800\n${'水'.repeat(900)}`), outputLanguage: '跟随原文' };
  const http = vi.fn<typeof fetch>().mockImplementation(async () => reply('要点'));
  vi.stubGlobal('fetch', http);
  const events = await Array.fromAsync(summarize(input));
  expect(events.at(-1)).toEqual({ type: 'done' });
  expect(http.mock.calls.length).toBeLessThan(10);
  const mapPrompt = JSON.parse(String(http.mock.calls[0]![1]?.body)).messages[0].content;
  expect(mapPrompt).toContain('原文的主要语言');
  expect(mapPrompt).not.toContain('跟随原文');
});
