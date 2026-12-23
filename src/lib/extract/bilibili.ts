import type { SubtitleTrack } from '../../shared/types';
import { mixinKey, sign } from './wbi';

const api = 'https://api.bilibili.com/x';
let cached: { key: string; expires: number } | undefined;

async function request<T>(path: string): Promise<T> {
  const response = await fetch(`${api}/${path}`, { credentials: 'include' });
  if (!response.ok) throw new Error('Bilibili request failed');
  const { data, code } = await response.json();
  if (!data || (code && !(path === 'web-interface/nav' && code === -101))) throw new Error('Bilibili API unavailable');
  return data;
}

async function nav() {
  const data = await request<{ isLogin: boolean; wbi_img: Parameters<typeof mixinKey>[0] }>('web-interface/nav');
  const key = mixinKey(data.wbi_img);
  cached = { key, expires: Date.now() + 3600000 };
  return { key, loggedIn: data.isLogin };
}

interface View {
  aid: number; bvid: string; cid: number; pages?: { page?: number; cid: number }[]; title: string; desc: string;
}

interface Player {
  subtitle?: { subtitles?: { id: number; id_str?: string; lan: string; lan_doc: string; subtitle_url: string }[] };
}

export async function bilibili(id: string, part: number) {
  const param = id.startsWith('av') ? `aid=${id.slice(2)}` : `bvid=${id}`;
  const view = await request<View>(`web-interface/view?${param}`);
  const { aid, bvid, pages, title, desc: description } = view;
  const cid = pages?.find((p, i) => (p.page ?? i + 1) === part)?.cid ?? (part === 1 ? view.cid : undefined);
  const tracks: SubtitleTrack[] = [];
  const info = { title, description, tracks, videoId: bvid };
  if (!cid) return { ...info, notice: 'partMissing' as const };
  try {
    const auth = cached && cached.expires > Date.now() ? { key: cached.key, loggedIn: undefined } : await nav();
    const player = await request<Player>(`player/wbi/v2?${sign({ aid, bvid, cid }, auth.key)}`);
    for (const item of player.subtitle?.subtitles ?? []) {
      const url = URL.parse(item.subtitle_url?.replace(/^\/\//, 'https://'));
      if (url?.protocol !== 'https:' || !/(^|\.)(hdslb|bilibili|biliapi)\.com$/.test(url.hostname)) continue;
      tracks.push({
        id: item.id_str || String(item.id ?? item.lan), label: item.lan_doc || item.lan, languageCode: item.lan,
        isAuto: item.lan.startsWith('ai-'), url: url.href,
      });
    }
    if (!tracks.length && !(auth.loggedIn ?? (await nav()).loggedIn)) {
      return { ...info, notice: 'login' as const };
    }
    return { ...info, notice: undefined };
  } catch {
    cached = undefined;
    return { ...info, notice: 'listFailed' as const };
  }
}

export async function bilibiliSegments(track: SubtitleTrack) {
  const response = await fetch(track.url, { redirect: 'error' });
  if (!response.ok) throw new Error('Subtitle download failed');
  const data: { body: { from: number; to?: number; content: string }[] } = await response.json();
  return data.body.flatMap(({ from, to, content }) => {
    const text = content?.trim();
    return text && Number.isFinite(from) && from >= 0 ? [{ startSec: from, endSec: to, text }] : [];
  });
}
