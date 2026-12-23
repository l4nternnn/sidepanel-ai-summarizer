const tracking = /^(utm_.*|spm|spm_id_from|fbclid|gclid|vd_source|share_source|share_medium|share_session_id|share_tag|msclkid|dclid|mc_cid|mc_eid)$/i;

export function videoTarget(url: URL) {
  if (!/^https?:$/.test(url.protocol)) return;
  const id = url.searchParams.get('v');
  if (/^(www\.|m\.)?youtube\.com$/.test(url.hostname) && url.pathname === '/watch' && id) {
    return { sourceType: 'youtube', id } as const;
  }
  const match = /^\/video\/(BV[a-zA-Z0-9]+|av\d+)\/?$/.exec(url.pathname);
  if (/^(www\.|m\.)?bilibili\.com$/.test(url.hostname) && match) {
    const p = Number(url.searchParams.get('p'));
    return { sourceType: 'bilibili', id: match[1]!, part: Number.isSafeInteger(p) && p > 0 ? p : 1 } as const;
  }
}

export function promptUrl(rawUrl?: string) {
  if (!rawUrl) return '';
  try {
    const url = new URL(rawUrl);
    return /^https?:$/.test(url.protocol) ? url.origin + url.pathname : '';
  } catch {
    return '';
  }
}

export function normalizeUrl(rawUrl: string) {
  const url = new URL(rawUrl);
  if (!/^#!?\//.test(url.hash)) url.hash = '';
  const video = videoTarget(url);
  for (const key of [...url.searchParams.keys()]) {
    if (tracking.test(key)) url.searchParams.delete(key);
  }
  if (video?.sourceType === 'bilibili') {
    url.pathname = `/video/${video.id}`;
    if (video.part === 1) url.searchParams.delete('p');
    else url.searchParams.set('p', String(video.part));
  }
  if (video?.sourceType === 'youtube') {
    for (const key of ['t', 'start', 'si']) url.searchParams.delete(key);
  }
  url.searchParams.sort();
  return url.href;
}
