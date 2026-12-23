const MIXIN_KEY_ENC_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35,
  27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
  37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4,
  22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
];

// RFC 1321, little-endian words. Used only for Bilibili's WBI query format.
function md5(input: string) {
  const bytes = new TextEncoder().encode(input);
  const buffer = new ArrayBuffer(Math.ceil((bytes.length + 9) / 64) * 64);
  const view = new DataView(buffer);
  new Uint8Array(buffer).set(bytes);
  view.setUint8(bytes.length, 0x80);
  view.setBigUint64(buffer.byteLength - 8, BigInt(bytes.length) * 8n, true);
  const shifts = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476;
  for (let offset = 0; offset < buffer.byteLength; offset += 64) {
    let a = h0, b = h1, c = h2, d = h3;
    for (let i = 0; i < 64; i++) {
      const round = i >> 4;
      const f = round === 0 ? (b & c) | (~b & d) : round === 1 ? (d & b) | (~d & c)
        : round === 2 ? b ^ c ^ d : c ^ (b | ~d);
      const index = [i, 5 * i + 1, 3 * i + 5, 7 * i][round]! % 16;
      const shift = shifts[round * 4 + i % 4]!;
      const k = Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000);
      const word = a + f + k + view.getUint32(offset + index * 4, true);
      const next = b + ((word << shift) | (word >>> (32 - shift)));
      a = d; d = c; c = b; b = next | 0;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
  }
  [h0, h1, h2, h3].forEach((word, i) => view.setUint32(i * 4, word, true));
  return Array.from(new Uint8Array(buffer, 0, 16), n => n.toString(16).padStart(2, '0')).join('');
}

export function mixinKey(images: { img_url: string; sub_url: string }) {
  const raw = [images.img_url, images.sub_url].map(url => new URL(url).pathname.split('/').at(-1)!.split('.')[0]).join('');
  if (raw.length < 64) throw new Error('Incomplete WBI image URLs');
  return MIXIN_KEY_ENC_TAB.slice(0, 32).map(i => raw[i]).join('');
}

export function sign(params: Record<string, string | number>, key: string) {
  const query = Object.entries({ ...params, wts: Math.floor(Date.now() / 1000) })
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v).replace(/[!'()*]/g, ''))}`).join('&');
  return `${query}&w_rid=${md5(query + key)}`;
}
