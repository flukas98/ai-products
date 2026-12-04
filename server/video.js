// Reels: each scene = moving background (Ken Burns zoom on the AI image, or a Veo clip)
// + the static text/logo overlay, joined with crossfades. Output: 1080x1920 H.264 MP4, 30 fps.
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import ffmpegPath from 'ffmpeg-static';
import { config } from './config.js';

const FPS = 30;
const XFADE = 0.6;

function run(args) {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}: ${err.slice(-800)}`))));
  });
}

/**
 * @param {object} o
 * @param {{bg:string, overlay:string, clip?:string}[]} o.scenes  file paths per scene
 * @param {number} o.totalSeconds target length (max 60)
 * @param {string} o.out output mp4 path
 */
export async function buildReel({ scenes, totalSeconds, out }) {
  const n = scenes.length;
  const total = Math.max(5, Math.min(60, totalSeconds || 20));
  const d = n > 1 ? (total + (n - 1) * XFADE) / n : total;
  const frames = Math.round(d * FPS);
  const args = [];
  const filters = [];

  scenes.forEach((s, i) => {
    if (s.clip) args.push('-i', s.clip);
    else args.push('-i', s.bg);
    args.push('-loop', '1', '-framerate', String(FPS), '-i', s.overlay);
    const bgIn = `${i * 2}:v`, ovIn = `${i * 2 + 1}:v`;
    const dir = i % 2 === 0 ? 1 : -1; // alternate zoom in / zoom out for rhythm
    const z = dir > 0 ? `min(1+on*${(0.12 / frames).toFixed(6)},1.12)` : `max(1.12-on*${(0.12 / frames).toFixed(6)},1)`;
    const motion = s.clip
      ? `[${bgIn}]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=${FPS},tpad=stop_mode=clone:stop_duration=${d.toFixed(2)},trim=duration=${d.toFixed(3)},setpts=PTS-STARTPTS[m${i}]`
      : `[${bgIn}]scale=2160:3840,zoompan=z='${z}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=1080x1920:fps=${FPS}[m${i}]`;
    filters.push(motion);
    filters.push(`[m${i}][${ovIn}]overlay=0:0:shortest=1,format=yuv420p,setsar=1,settb=AVTB,trim=duration=${d.toFixed(3)},setpts=PTS-STARTPTS[v${i}]`);
  });

  let last = 'v0';
  for (let i = 1; i < n; i++) {
    const offset = (i * (d - XFADE)).toFixed(3);
    filters.push(`[${last}][v${i}]xfade=transition=fade:duration=${XFADE}:offset=${offset}[x${i}]`);
    last = `x${i}`;
  }

  await run([
    ...args,
    '-filter_complex', filters.join(';'),
    '-map', `[${last}]`,
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', String(FPS),
    '-movflags', '+faststart',
    out,
  ]);
  return { seconds: n * d - (n - 1) * XFADE };
}

// ---------------------------------------------------------------- Google Veo (paid, optional)
const API = 'https://generativelanguage.googleapis.com/v1beta';

export async function veoClip({ prompt, imageBase64, out, onProgress = () => {} }) {
  if (!config.gemini.key) throw new Error('GEMINI_API_KEY is not set');
  const headers = { 'content-type': 'application/json', 'x-goog-api-key': config.gemini.key };
  const instance = { prompt };
  if (imageBase64) instance.image = { bytesBase64Encoded: imageBase64, mimeType: 'image/png' };
  const start = await fetch(`${API}/models/${config.gemini.veoModel}:predictLongRunning`, {
    method: 'POST', headers,
    body: JSON.stringify({ instances: [instance], parameters: { aspectRatio: '9:16' } }),
  });
  let op = await start.json();
  if (!start.ok) throw new Error(`Veo HTTP ${start.status}: ${JSON.stringify(op.error || op).slice(0, 300)}`);
  const began = Date.now();
  while (!op.done) {
    if (Date.now() - began > 8 * 60_000) throw new Error('Veo timed out after 8 minutes');
    onProgress(`Veo rendering… ${Math.round((Date.now() - began) / 1000)} s`);
    await new Promise((r) => setTimeout(r, 10_000));
    op = await (await fetch(`${API}/${op.name}`, { headers })).json();
  }
  if (op.error) throw new Error(`Veo failed: ${op.error.message}`);
  const uri = op.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri;
  if (!uri) throw new Error('Veo returned no video (possibly filtered)');
  const vid = await fetch(uri, { headers: { 'x-goog-api-key': config.gemini.key } });
  if (!vid.ok) throw new Error(`Veo download HTTP ${vid.status}`);
  await fs.writeFile(out, Buffer.from(await vid.arrayBuffer()));
  return out;
}
