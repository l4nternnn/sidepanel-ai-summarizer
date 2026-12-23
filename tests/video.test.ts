import { beforeEach, expect, test, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import background from '../entrypoints/background';
import type { PreviewResponse } from '../src/shared/types';

beforeEach(async () => {
  fakeBrowser.reset();
  await fakeBrowser.windows.create({ focused: true });
  vi.spyOn(fakeBrowser.runtime.onConnect, 'addListener').mockImplementation(() => {});
  vi.spyOn(fakeBrowser.storage.local, 'setAccessLevel').mockResolvedValue();
  vi.spyOn(fakeBrowser.sidePanel, 'setPanelBehavior').mockResolvedValue();
  vi.stubGlobal('fetch', vi.fn());
  background.main();
});

async function preview(url: string, trackId?: string) {
  const tab = await fakeBrowser.tabs.create({ active: true, url });
  const response = await new Promise<PreviewResponse>((resolve, reject) => {
    void fakeBrowser.runtime.onMessage.trigger({ type: 'preview', url, tabId: tab.id, trackId },
      { url: fakeBrowser.runtime.getURL('/sidepanel.html') }, resolve).catch(reject);
  });
  if ('error' in response) throw new Error(response.error);
  return response.page;
}

const track = (languageCode: string, kind?: string) => ({
  languageCode, kind, name: { runs: [{ text: `${languageCode} 字幕` }] },
  baseUrl: `https://www.youtube.com/api/timedtext?lang=${languageCode}&fmt=srv3`,
});

test.each(['video', 'bwp-video'])('B站定位 %s 播放，切 P 后拒绝旧页面跳转', async tag => {
  const url = 'https://www.bilibili.com/video/BVabc?p=2';
  const tab = await fakeBrowser.tabs.create({ active: true, url });
  const player = Object.assign(document.createElement(tag), { currentTime: 0, play: vi.fn().mockResolvedValue(undefined) });
  document.body.replaceChildren(player);
  vi.spyOn(fakeBrowser.scripting, 'executeScript').mockImplementation(async injection =>
    [{ frameId: 0, documentId: 'doc', result: 'args' in injection && injection.func(...injection.args) }]);
  const seek = (seconds: number) => new Promise(resolve => {
    void fakeBrowser.runtime.onMessage.trigger({ type: 'seek', tabId: tab.id, url, seconds },
      { url: fakeBrowser.runtime.getURL('/sidepanel.html') }, resolve);
  });
  expect(await seek(225)).toBe(true);
  expect(player.currentTime).toBe(225);
  expect(player.play).toHaveBeenCalledOnce();
  await fakeBrowser.tabs.update(tab.id!, { url: 'https://www.bilibili.com/video/BVabc?p=3' });
  expect(await seek(3)).toBe(false);
  expect(player.currentTime).toBe(225);
});

test('B站按分 P 签名，复用 WBI 密钥，补全字幕地址并在未登录时给出提示', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(1702204169000);
  const info = () => Response.json({ data: {
    aid: 123, bvid: 'BVabc', cid: 111, title: '课程', desc: '简介', pages: [{ cid: 111 }, { cid: 222 }],
  } });
  const nav = () => Response.json({ code: -101, data: { isLogin: false, wbi_img: {
    img_url: 'https://i0.hdslb.com/bfs/wbi/7cd084941338484aae1ad9425b84077c.png',
    sub_url: 'https://i0.hdslb.com/bfs/wbi/4932caff0ff746eab6f01bf08b70ac45.png',
  } } });
  vi.mocked(fetch).mockResolvedValueOnce(info()).mockResolvedValueOnce(nav())
    .mockResolvedValueOnce(Response.json({ code: 0, data: { subtitle: { subtitles: [
      { id: 1, lan: 'ai-zh', lan_doc: '自动', subtitle_url: '//i0.hdslb.com/auto.json' },
      { id: 2, lan: 'en', lan_doc: 'English', subtitle_url: '//i0.hdslb.com/en.json' },
      { id: 3, lan: 'zh-CN', lan_doc: '中文', subtitle_url: '//i0.hdslb.com/zh.json' },
    ] } } }))
    .mockResolvedValueOnce(Response.json({ body: [{ from: 1.2, to: 4.56, content: '开场' }] }));
  const page = await preview('https://www.bilibili.com/video/BVabc/?p=2');
  expect(page).toMatchObject({
    sourceType: 'bilibili', videoId: 'BVabc', title: '课程', description: '简介', activeTrackId: '3',
    tracks: [{ isAuto: true }, { isAuto: false }, { isAuto: false }],
    segments: [{ startSec: 1.2, endSec: 4.56, text: '开场' }], text: '[00:01] 开场',
  });
  const api = 'https://api.bilibili.com/x';
  expect(vi.mocked(fetch).mock.calls.map(args => String(args[0]))).toEqual([
    `${api}/web-interface/view?bvid=BVabc`, `${api}/web-interface/nav`,
    `${api}/player/wbi/v2?aid=123&bvid=BVabc&cid=222&wts=1702204169&w_rid=8e04b8f4792855315b7af5a40eab9eea`,
    'https://i0.hdslb.com/zh.json',
  ]);
  for (const [, options] of vi.mocked(fetch).mock.calls.slice(1, 3)) expect(options?.credentials).toBe('include');
  vi.mocked(fetch).mockResolvedValueOnce(info())
    .mockResolvedValueOnce(Response.json({ data: { subtitle: { subtitles: [] } } })).mockResolvedValueOnce(nav());
  const empty = await preview('https://bilibili.com/video/av123');
  expect(vi.mocked(fetch).mock.calls[4]![0]).toBe(`${api}/web-interface/view?aid=123`);
  expect(vi.mocked(fetch).mock.calls[5]![0]).toContain('cid=111');
  expect(empty.subtitleNotice).toBe('未检测到可用字幕，如未登录 B站网页版请先登录后重试');
});

test('YouTube SPA 旧播放器需回退当前 HTML，校验 ID，按人工优先和语言选轨并合并 json3 时间窗', async () => {
  const url = 'https://m.youtube.com/watch?v=new';
  document.body.innerHTML = '<div id="movie_player"></div>';
  Object.assign(document.getElementById('movie_player')!, {
    getPlayerResponse: () => ({ videoDetails: { videoId: 'old' } }),
  });
  vi.spyOn(fakeBrowser.scripting, 'executeScript').mockImplementation(async injection =>
    [{ frameId: 0, documentId: 'doc', result: injection.func!() }]);
  const player = {
    videoDetails: { videoId: 'new', title: '嵌套 } 例子', shortDescription: '详情' },
    captions: { playerCaptionsTracklistRenderer: { captionTracks: [track('zh', 'asr'), track('it'), track('en')] } },
  };
  vi.mocked(fetch)
    .mockResolvedValueOnce(new Response(`<script>var ytInitialPlayerResponse = ${JSON.stringify(player)};run();</script>`))
    .mockResolvedValueOnce(Response.json({ events: [
      { tStartMs: 0 }, { tStartMs: 12450, dDurationMs: 3200, segs: [{ utf8: 'Welcome ' }, { utf8: 'back' }] },
      { tStartMs: 14000, segs: [{ utf8: '\n' }] }, { tStartMs: 16000, segs: [{ utf8: 'again' }] },
      { tStartMs: 3730000, segs: [{ utf8: 'End' }] },
    ] }));
  const page = await preview(url);
  expect(fakeBrowser.scripting.executeScript).toHaveBeenCalledWith(expect.objectContaining({ world: 'MAIN', target: { tabId: 1 } }));
  expect(vi.mocked(fetch).mock.calls.map(args => String(args[0]))).toEqual([url, 'https://www.youtube.com/api/timedtext?lang=en&fmt=json3']);
  expect(page).toMatchObject({
    sourceType: 'youtube', videoId: 'new', description: '详情', title: '嵌套 } 例子',
    text: '[00:12] Welcome back again\n[01:02:10] End',
    segments: [{ startSec: 12, text: 'Welcome back' }, { startSec: 16 }, { startSec: 3730 }],
  });
  expect(page.tracks?.find(t => t.id === page.activeTrackId)).toMatchObject({ label: 'en 字幕', isAuto: false });
});

test('YouTube 注入失败且 HTML 也是旧视频时不拉取错误字幕', async () => {
  vi.spyOn(fakeBrowser.scripting, 'executeScript').mockRejectedValue(new Error('not ready'));
  const data = {
    videoDetails: { videoId: 'previous', title: '旧视频' },
    captions: { playerCaptionsTracklistRenderer: { captionTracks: [track('en')] } },
  };
  vi.mocked(fetch).mockResolvedValueOnce(new Response(`window["ytInitialPlayerResponse"] = ${JSON.stringify(data)};`));
  const page = await preview('https://youtube.com/watch?v=next');
  expect(page).toMatchObject({ videoId: 'next', tracks: [], text: '', subtitleNotice: expect.stringContaining('无法读取') });
  expect(page.title).not.toBe('旧视频');
  expect(fetch).toHaveBeenCalledOnce();
});

test.each([
  { tracks: [track('fr'), track('ja')], expected: 'ja' },
  { tracks: [track('en', 'asr'), track('zh-Hans', 'asr')], expected: 'zh-Hans' },
  { tracks: [track('it'), track('de')], expected: 'it' },
])('YouTube 原语言、自动中文和首条可用轨道：$expected', async ({ tracks, expected }) => {
  document.body.replaceChildren();
  vi.stubGlobal('ytInitialPlayerResponse', {
    videoDetails: { videoId: 'match', defaultAudioLanguage: 'ja' },
    captions: { playerCaptionsTracklistRenderer: { captionTracks: tracks } },
  });
  vi.spyOn(fakeBrowser.scripting, 'executeScript').mockImplementation(async injection =>
    [{ frameId: 0, documentId: 'doc', result: injection.func!() }]);
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ events: [{ tStartMs: 0, segs: [{ utf8: '句子' }] }] }));
  const page = await preview('https://www.youtube.com/watch?v=match');
  expect(page.tracks?.find(t => t.id === page.activeTrackId)?.languageCode).toBe(expected);
  expect(vi.mocked(fetch).mock.calls[0]![0]).toContain(`lang=${expected}&fmt=json3`);
});
