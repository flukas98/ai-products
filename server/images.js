// Background image providers: pollinations (free), gemini (paid, accepts reference images), gradient (offline).
import sharp from 'sharp';
import { config } from './config.js';

const TIMEOUT_MS = 150_000;

async function fetchImage(url, headers = {}) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const type = res.headers.get('content-type') || '';
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  if (!type.startsWith('image/')) throw new Error(`Expected an image, got ${type}`);
  return Buffer.from(await res.arrayBuffer());
}

async function pollinations({ prompt, width, height, seed, onWait }) {
  const q = new URLSearchParams({ width, height, seed, model: config.pollinations.model, nologo: 'true', enhance: 'false' });
  const enc = encodeURIComponent(prompt.slice(0, 1800));
  const keyed = !!config.pollinations.key;
  const url = keyed ? `https://gen.pollinations.ai/image/${enc}?${q}` : `https://image.pollinations.ai/prompt/${enc}?${q}`;
  const headers = keyed ? { authorization: `Bearer ${config.pollinations.key}` } : {};
  // The anonymous tier allows about 1 image per 45 s per IP (HTTP 402/429 "Retry after Ns"): wait and retry.
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetchImage(url, headers);
    } catch (e) {
      const limited = /HTTP (402|429)/.test(e.message);
      const network = e.name === 'TimeoutError' || /fetch failed|HTTP 5\d\d/.test(e.message);
      if ((!limited && !network) || attempt >= 4) throw e;
      const secs = limited ? Math.min(70, Number(e.message.match(/after (\d+)\s*s/i)?.[1] || 45) + 2) : 10 * attempt;
      onWait?.(limited
        ? `Pollinations free limit: waiting ${secs} s (add a free POLLINATIONS_API_KEY to skip this)`
        : `Pollinations did not respond (${e.message.slice(0, 60)}), retrying in ${secs} s`);
      await new Promise((r) => setTimeout(r, secs * 1000));
    }
  }
}

async function geminiImage({ prompt, width, height, refs }) {
  if (!config.gemini.key) throw new Error('GEMINI_API_KEY is not set');
  const aspectRatio = height / width > 1.5 ? '9:16' : '4:5';
  const parts = [
    ...refs.map((r) => ({ inline_data: { mime_type: r.mime, data: r.data } })),
    { text: refs.length ? `${prompt}\nThe attached image(s) are the real product/logo: reproduce packaging, label and colours exactly.` : prompt },
  ];
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${config.gemini.imageModel}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': config.gemini.key },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio } },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Gemini image HTTP ${res.status}: ${JSON.stringify(data.error || data).slice(0, 300)}`);
  const part = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData || p.inline_data);
  const inline = part?.inlineData || part?.inline_data;
  if (!inline) throw new Error('Gemini returned no image (it may have been blocked by safety filters)');
  return Buffer.from(inline.data, 'base64');
}

export async function gradient({ width, height, colors = {}, seed = 1 }) {
  const a = colors.primary || '#1f2937';
  const b = colors.dark || '#0b0f19';
  const c = colors.accent || colors.secondary || '#64748b';
  const cx = 20 + (seed % 60);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>
      <radialGradient id="r" cx="${cx}%" cy="28%" r="60%"><stop offset="0" stop-color="${c}" stop-opacity="0.55"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>
    </defs>
    <rect width="100%" height="100%" fill="url(#g)"/><rect width="100%" height="100%" fill="url(#r)"/>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/**
 * @returns {Promise<{buffer:Buffer, provider:string, warning?:string}>}
 * Falls back to a brand gradient if the AI provider fails, so a run never dies on one image.
 */
export async function generateBackground({ provider, prompt, width, height, seed, refs = [], colors, onWait }) {
  try {
    if (provider === 'pollinations') return { buffer: await pollinations({ prompt, width, height, seed, onWait }), provider };
    if (provider === 'gemini') return { buffer: await geminiImage({ prompt, width, height, refs }), provider };
    return { buffer: await gradient({ width, height, colors, seed }), provider: 'gradient' };
  } catch (e) {
    return {
      buffer: await gradient({ width, height, colors, seed }),
      provider: 'gradient',
      warning: `${provider} failed (${e.message.slice(0, 200)}); used brand gradient instead`,
    };
  }
}
