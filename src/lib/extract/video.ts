import type { ExtractedContent, SubtitleTrack, UiLanguage } from '../../shared/types';
import { translator, type MessageKey } from '../../shared/i18n';
import { normalizeUrl, type videoTarget } from '../../shared/url';
import { youtube, youtubeSegments } from './youtube';
import { bilibili, bilibiliSegments } from './bilibili';

type Target = NonNullable<ReturnType<typeof videoTarget>>;
type Segments = NonNullable<ExtractedContent['segments']>;

interface VideoSiteAdapter {
  load(input: { id: string; part?: number; tabId: number; rawUrl: string }): Promise<{
    title?: string; description?: string; tracks: SubtitleTrack[];
    videoId?: string; notice?: MessageKey; language?: string;
  }>;
  segments(track: SubtitleTrack): Promise<Segments>;
}

const sites: Record<Target['sourceType'], VideoSiteAdapter> = {
  youtube: { load: ({ tabId, rawUrl, id }) => youtube(tabId, rawUrl, id), segments: youtubeSegments },
  bilibili: { load: ({ id, part = 1 }) => bilibili(id, part), segments: bilibiliSegments },
};

function rank(track: SubtitleTrack, original?: string) {
  const lang = track.languageCode.toLowerCase().replace(/^ai-/, '').split('-')[0];
  const priority = lang === 'zh' ? 0 : lang === 'en' || lang === original?.toLowerCase().split('-')[0] ? 1 : 2;
  return (track.isAuto ? 3 : 0) + priority;
}

function format(segments: Segments) {
  const lines: string[] = [];
  let start = -Infinity;
  for (const { startSec, text } of segments) {
    if (startSec - start >= 20) {
      start = startSec;
      const time = [Math.floor(start / 60) % 60, Math.floor(start % 60)];
      if (start >= 3600) time.unshift(Math.floor(start / 3600));
      lines.push(`[${time.map(n => String(n).padStart(2, '0')).join(':')}] ${text}`);
    } else lines[lines.length - 1] += ` ${text}`;
  }
  return lines.join('\n');
}

export async function extractVideo(target: Target, tabId: number, rawUrl: string, title: string, trackId?: string,
  uiLanguage: UiLanguage = 'zh-CN'): Promise<ExtractedContent> {
  let notice: MessageKey | undefined;
  const page: ExtractedContent = {
    rawUrl, normalizedUrl: normalizeUrl(rawUrl), title, sourceType: target.sourceType, videoId: target.id,
    tracks: [], text: '', charCount: 0, extractionMethod: 'metadata-fallback',
  };
  try {
    const adapter = sites[target.sourceType];
    const info = await adapter.load({ ...target, tabId, rawUrl });
    page.title = info.title || title;
    page.description = info.description;
    page.tracks = info.tracks;
    page.videoId = info.videoId ?? target.id;
    notice = info.notice;
    const { language } = info;
    const candidates = trackId ? info.tracks.filter(t => t.id === trackId)
      : [...info.tracks].sort((a, b) => rank(a, language) - rank(b, language));
    for (const track of candidates) {
      try {
        const segments = await adapter.segments(track);
        if (!segments.length) continue;
        const text = format(segments);
        return { ...page, subtitleNotice: undefined, segments, activeTrackId: track.id, text,
          charCount: text.length, extractionMethod: 'subtitle' as const };
      } catch {
        // A missing or expired track need not invalidate the other languages.
        notice = 'downloadFailed';
      }
    }
    notice ??= trackId ? 'emptyTrack' : 'noSubtitles';
  } catch {
    notice = 'videoFailed';
  }
  return { ...page, subtitleNoticeKey: notice, subtitleNotice: translator(uiLanguage)(notice) };
}
