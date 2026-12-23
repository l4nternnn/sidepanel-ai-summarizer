import { browser } from 'wxt/browser';
import type { SubtitleTrack } from '../../shared/types';

interface PlayerResponse {
  videoDetails?: { videoId: string; title?: string; shortDescription?: string; defaultAudioLanguage?: string };
  captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: {
    baseUrl: string; name?: { simpleText?: string; runs?: { text: string }[] };
    languageCode: string; kind?: string; vssId?: string;
  }[] } };
}

// Match balanced JSON only, without evaluating scripts or treating quoted braces as delimiters.
function parsePlayer(html: string, id: string) {
  for (const match of html.matchAll(/ytInitialPlayerResponse["']?\]?\s*=\s*(?=\{)/g)) {
    const start = match.index + match[0].length;
    let depth = 0;
    let quoted = false;
    for (let i = start; i < html.length; i++) {
      const c = html[i];
      if (quoted && c === '\\') { i++; continue; }
      if (c === '"') quoted = !quoted;
      if (quoted) continue;
      if (c === '{') depth++;
      if (c === '}' && --depth === 0) {
        try {
          const data: PlayerResponse = JSON.parse(html.slice(start, i + 1));
          if (data.videoDetails?.videoId === id) return data;
        } catch { /* An unrelated assignment may precede the player JSON. */ }
        break;
      }
    }
  }
  throw new Error('Video ID mismatch');
}

export async function youtube(tabId: number, url: string, id: string) {
  const injected = await browser.scripting.executeScript<[], PlayerResponse | undefined>({
    target: { tabId }, world: 'MAIN',
    func: () => {
      const player = document.getElementById('movie_player') as (HTMLElement & { getPlayerResponse?(): PlayerResponse }) | null;
      return player?.getPlayerResponse?.() ?? (window as Window & { ytInitialPlayerResponse?: PlayerResponse }).ytInitialPlayerResponse;
    },
  }).catch(() => []);
  let data = injected[0]?.result;
  if (data?.videoDetails?.videoId !== id) {
    const response = await fetch(url);
    if (!response.ok) throw new Error('Video page unavailable');
    data = parsePlayer(await response.text(), id);
  }
  const details = data.videoDetails!;
  const tracks: SubtitleTrack[] = [];
  for (const item of data.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? []) {
    const target = URL.parse(item.baseUrl);
    if (target?.protocol !== 'https:' || !/(^|\.)youtube\.com$/.test(target.hostname)) continue;
    const { languageCode, kind, name } = item;
    tracks.push({
      id: item.vssId || `${kind ?? 'cc'}:${languageCode}:${tracks.length}`, languageCode, isAuto: kind === 'asr',
      label: name?.simpleText || name?.runs?.map(r => r.text).join('') || languageCode, url: target.href,
    });
  }
  return {
    title: details.title, description: details.shortDescription, tracks,
    language: details.defaultAudioLanguage ?? tracks.find(t => t.isAuto)?.languageCode,
  };
}

export async function youtubeSegments(track: SubtitleTrack) {
  const url = new URL(track.url);
  url.searchParams.set('fmt', 'json3');
  const response = await fetch(url.href, { redirect: 'error' });
  if (!response.ok) throw new Error('Subtitle request failed');
  const data: { events: { tStartMs: number; dDurationMs?: number; segs?: { utf8: string }[] }[] } = await response.json();
  return data.events.flatMap(({ tStartMs, dDurationMs, segs }) => {
    const text = segs?.map(s => s.utf8).join('').replace(/\s+/g, ' ').trim();
    return text && Number.isFinite(tStartMs) && tStartMs >= 0 ? [{
      startSec: Math.floor(tStartMs / 1000), endSec: dDurationMs == null ? undefined : (tStartMs + dDurationMs) / 1000, text,
    }] : [];
  });
}
