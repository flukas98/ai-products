// The recipe. Each phase: reads the saved output of earlier phases, does its work, saves its own output.
// Brief (inputs) -> 1 Analysis -> 2 Plan -> 3 Prompts -> 4 Generate -> 5 Review -> Delivery (export ZIP)
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { PHASES, getProject, updateProject, projectDir, assetPath } from './store.js';
import { callLlmJson } from './llm.js';
import { gatherSources } from './sources.js';
import { analysisPrompt, planPrompt, promptsPrompt, reviewPrompt } from './prompts.js';
import { generateBackground } from './images.js';
import { composeSlide, sizeFor } from './compositor.js';
import { buildReel, veoClip } from './video.js';
import * as demo from './demo.js';

const running = new Map(); // `${id}:${phase}` -> true

// ---------------------------------------------------------------- helpers
async function imageForLlm(file, maxSide = 1024) {
  const buf = await sharp(file).resize(maxSide, maxSide, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
  return { mime: 'image/jpeg', data: buf.toString('base64') };
}

function setStatus(id, phase, patch) {
  return updateProject(id, (p) => { Object.assign(p.phases[phase], patch); });
}

const logger = (id) => (entry) => updateProject(id, (p) => {
  p.log.push(entry);
  if (p.log.length > 200) p.log = p.log.slice(-200);
});

function requirePhase(p, phase) {
  const ph = p.phases[phase];
  if (!ph?.data) throw new Error(`Run the "${phase}" phase first.`);
  return ph.data;
}

/** Start a phase in the background. The UI polls the project to follow progress. */
export function startPhase(id, phase, opts = {}) {
  if (!PHASES.includes(phase)) throw new Error(`Unknown phase ${phase}`);
  const key = `${id}:${phase}`;
  if (running.get(key)) throw new Error(`${phase} is already running`);
  running.set(key, true);
  const fn = { analysis: runAnalysis, plan: runPlan, prompts: runPrompts, generate: runGenerate, review: runReview }[phase];
  const started = setStatus(id, phase, { status: 'running', message: 'Starting…', error: null });
  const job = (async () => {
    try {
      await started;
      const progress = (message) => setStatus(id, phase, { message });
      const data = await fn(id, progress, opts);
      await updateProject(id, (p) => {
        Object.assign(p.phases[phase], { status: 'done', message: '', data, stale: false, approved: false, updatedAt: new Date().toISOString() });
        // Later phases were built on the old output: flag them, keep them.
        for (const later of PHASES.slice(PHASES.indexOf(phase) + 1)) if (p.phases[later].data) p.phases[later].stale = true;
      });
    } catch (e) {
      console.error(`[${id}] ${phase} failed:`, e);
      await setStatus(id, phase, { status: 'error', message: '', error: e.message });
    } finally {
      running.delete(key);
    }
  })();
  return { job, started };
}

// ---------------------------------------------------------------- Phase 1: brand analysis
async function runAnalysis(id, progress) {
  const p = await getProject(id);
  if (!p.brief.brandName) throw new Error('Fill in the brand name in the brief first.');
  progress('Reading website, shop and reference links…');
  const sources = await gatherSources(p.brief, progress);

  // Attach the user's images: Instagram screenshots first (style), then logo, products, inspiration.
  const order = { instagram: 0, logo: 1, product: 2, inspiration: 3 };
  const assets = [...p.assets].sort((a, b) => order[a.role] - order[b.role]).slice(0, 12);
  const images = [], imageNotes = [];
  const vision = p.settings.llm !== 'demo';
  if (vision) {
    for (const a of assets) {
      images.push(await imageForLlm(assetPath(p, a.id)));
      imageNotes.push(`${a.role}: ${a.name}`);
    }
  }
  progress(`Analysing the brand with ${p.settings.llm}${images.length ? ` (${images.length} images)` : ''}…`);
  const { system, prompt } = analysisPrompt({ brief: p.brief, sources, imageNotes });
  const analysis = await callLlmJson({
    provider: p.settings.llm, system, prompt, images, temperature: 0.3, phase: 'analysis',
    onLog: logger(id), demo: () => demo.analysis(p.brief, sources),
  });
  // Keep fetch results the model could not have known about.
  const seen = new Set((analysis.unavailableSources || []).map((u) => u.url));
  analysis.unavailableSources = [...(analysis.unavailableSources || []), ...sources.unavailable.filter((u) => !seen.has(u.url))];
  analysis._raw = { fetchedPages: sources.pages.map((x) => ({ url: x.url, title: x.title })), cssColors: sources.colors, shopProducts: sources.products.length };
  return analysis;
}

// ---------------------------------------------------------------- Phase 2: content plan
async function runPlan(id, progress) {
  const p = await getProject(id);
  const analysis = requirePhase(p, 'analysis');
  progress('Planning the posts…');
  const { system, prompt } = planPrompt({ brief: p.brief, analysis, language: p.settings.language });
  const plan = await callLlmJson({
    provider: p.settings.llm, system, prompt, temperature: 0.8, phase: 'plan',
    onLog: logger(id), demo: () => demo.plan(p.brief, p.settings.language),
  });
  if (!Array.isArray(plan.posts) || !plan.posts.length) throw new Error('The model returned no posts.');
  plan.posts = plan.posts.slice(0, p.brief.postCount).map((post, i) => normalizePost(post, i, p.brief));
  return plan;
}

function normalizePost(post, i, brief) {
  const formats = ['image', 'carousel', 'story', 'reel'];
  const forced = brief.formats?.[i];
  const format = forced && forced !== 'auto' ? forced : formats.includes(post.format) ? post.format : 'image';
  let slides = Array.isArray(post.slides) && post.slides.length ? post.slides : [{ headline: post.title, subtext: '', cta: '', layout: 'full-bleed', visual: post.concept }];
  if (format === 'image') slides = slides.slice(0, 1);
  if (format === 'carousel') slides = slides.slice(0, 8);
  if (format === 'story') slides = slides.slice(0, 6);
  if (format === 'reel') slides = slides.slice(0, 10);
  return {
    id: i + 1,
    title: post.title || `Post ${i + 1}`,
    goal: post.goal || '',
    format,
    concept: post.concept || '',
    rationale: post.rationale || '',
    productIds: Array.isArray(post.productIds) ? post.productIds.map(String) : [],
    durationSeconds: format === 'reel' ? Math.min(60, Number(post.durationSeconds) || brief.reelSeconds || 20) : undefined,
    slides: slides.map((s) => ({ headline: s.headline || '', subtext: s.subtext || '', cta: s.cta || '', layout: ['hero-product', 'text-focus', 'full-bleed'].includes(s.layout) ? s.layout : 'full-bleed', visual: s.visual || '' })),
    caption: post.caption || '',
    hashtags: Array.isArray(post.hashtags) ? post.hashtags : [],
  };
}

// ---------------------------------------------------------------- Phase 3: generation prompts (user-editable)
async function runPrompts(id, progress) {
  const p = await getProject(id);
  const analysis = requirePhase(p, 'analysis');
  const plan = requirePhase(p, 'plan');
  progress('Writing image and video prompts…');
  const ask = (forPlan) => {
    const q = promptsPrompt({ plan: forPlan, analysis, settings: p.settings, brief: p.brief });
    return callLlmJson({
      provider: p.settings.llm, system: q.system, prompt: q.prompt, temperature: 0.7, phase: 'prompts',
      onLog: logger(id), demo: () => demo.prompts(forPlan, analysis),
    });
  };
  const res = await ask(plan);
  // Smaller models sometimes return empty prompts for some posts: ask again for just those posts.
  const find = (r, postId) => (r.posts || []).find((x) => Number(x.id) === postId);
  const incomplete = (r, post) => {
    const x = find(r, post.id);
    return !x || post.slides.some((_, i) => !String(x.slides?.[i]?.imagePrompt || '').trim());
  };
  for (let round = 1; round <= 2; round++) {
    const missing = plan.posts.filter((post) => incomplete(res, post));
    if (!missing.length) break;
    progress(`Some prompts came back empty (posts ${missing.map((x) => x.id).join(', ')}), asking again…`);
    const again = await ask({ posts: missing });
    res.posts = [...(res.posts || []).filter((x) => !missing.some((m) => m.id === Number(x.id))), ...(again.posts || [])];
  }
  // Align with the plan so every slide has a prompt, even if the model skipped one.
  return {
    posts: plan.posts.map((post) => {
      const r = (res.posts || []).find((x) => Number(x.id) === post.id) || {};
      return {
        id: post.id,
        styleGuide: r.styleGuide || '',
        slides: post.slides.map((s, i) => ({
          imagePrompt: String(r.slides?.[i]?.imagePrompt || '').trim()
            || `${s.visual}. Photorealistic scene in the brand's world, warm natural light, calm darker lower third, no text, no letters, no logos.`,
          videoPrompt: post.format === 'reel' ? r.slides?.[i]?.videoPrompt || '' : '',
        })),
      };
    }),
  };
}

// ---------------------------------------------------------------- Phase 4: generate media
async function runGenerate(id, progress, { postIds } = {}) {
  const p = await getProject(id);
  const analysis = requirePhase(p, 'analysis');
  const plan = requirePhase(p, 'plan');
  const prompts = requirePhase(p, 'prompts');
  const prev = p.phases.generate.data?.posts || [];
  const dir = projectDir(id);
  const logo = p.assets.find((a) => a.role === 'logo');
  const logoPath = logo ? assetPath(p, logo.id) : null;
  const results = [];

  for (const post of plan.posts) {
    if (postIds && !postIds.includes(post.id)) {
      const kept = prev.find((x) => x.id === post.id);
      if (kept) results.push(kept);
      continue;
    }
    const pp = prompts.posts.find((x) => x.id === post.id);
    const outDir = path.join(dir, 'output', `post-${post.id}`);
    await fs.rm(outDir, { recursive: true, force: true });
    await fs.mkdir(outDir, { recursive: true });
    const { width, height } = sizeFor(post.format);
    const product = pickProduct(p, post);
    const refs = product && p.settings.image === 'gemini' ? [await imageForLlm(product, 1024)] : [];
    const files = [], warnings = [], scenes = [];

    for (let i = 0; i < post.slides.length; i++) {
      const slide = post.slides[i];
      progress(`Post ${post.id}: image ${i + 1}/${post.slides.length} (${p.settings.image})`);
      const prompt = [pp?.slides[i]?.imagePrompt, pp?.styleGuide].filter(Boolean).join(' ');
      const seed = p.settings.seed + post.id * 100 + i;
      const bg = await generateBackground({ provider: p.settings.image, prompt, width, height, seed, refs: slide.layout === 'hero-product' ? refs : [], colors: analysis.colors, onWait: (m) => progress(`Post ${post.id}, image ${i + 1}: ${m}`) });
      if (bg.warning) warnings.push(`Slide ${i + 1}: ${bg.warning}`);
      await fs.writeFile(path.join(outDir, `raw-${i + 1}.png`), bg.buffer);
      const placement = p.settings.image === 'gemini' && p.settings.productPlacement === 'ai' ? 'ai' : p.settings.productPlacement;
      const layers = await composeSlide({
        background: bg.buffer, format: post.format, slide, colors: analysis.colors,
        logoPath, productPath: product, index: i, total: post.slides.length, placement,
      });
      const name = post.format === 'image' ? 'post.png' : `${post.format === 'story' ? 'frame' : 'slide'}-${i + 1}.png`;
      await fs.writeFile(path.join(outDir, name), layers.final);
      files.push({ kind: 'image', file: `output/post-${post.id}/${name}`, slide: i + 1 });
      if (post.format === 'reel') {
        const bgFile = path.join(outDir, `layer-bg-${i + 1}.png`);
        const ovFile = path.join(outDir, `layer-overlay-${i + 1}.png`);
        await fs.writeFile(bgFile, layers.bgLayer);
        await fs.writeFile(ovFile, layers.overlay);
        scenes.push({ bg: bgFile, overlay: ovFile, videoPrompt: pp?.slides[i]?.videoPrompt });
      }
    }

    if (post.format === 'reel') {
      if (p.settings.video === 'veo') {
        for (let i = 0; i < scenes.length; i++) {
          progress(`Post ${post.id}: Veo clip ${i + 1}/${scenes.length}`);
          try {
            const clip = path.join(outDir, `veo-${i + 1}.mp4`);
            const img = (await sharp(scenes[i].bg).png().toBuffer()).toString('base64');
            await veoClip({ prompt: scenes[i].videoPrompt || post.slides[i].visual, imageBase64: img, out: clip, onProgress: (m) => progress(`Post ${post.id}, clip ${i + 1}: ${m}`) });
            scenes[i].clip = clip;
          } catch (e) {
            warnings.push(`Scene ${i + 1}: Veo failed (${e.message.slice(0, 160)}); used motion slideshow`);
          }
        }
      }
      progress(`Post ${post.id}: rendering reel (ffmpeg)…`);
      const { seconds } = await buildReel({ scenes, totalSeconds: post.durationSeconds, out: path.join(outDir, 'reel.mp4') });
      files.unshift({ kind: 'video', file: `output/post-${post.id}/reel.mp4`, seconds: Math.round(seconds) });
    }

    await fs.writeFile(path.join(outDir, 'caption.txt'), captionText(post));
    results.push({ id: post.id, format: post.format, files, warnings, provider: { image: p.settings.image, video: post.format === 'reel' ? p.settings.video : null }, generatedAt: new Date().toISOString() });
  }
  return { posts: results.sort((a, b) => a.id - b.id) };
}

function pickProduct(p, post) {
  const ids = post.productIds?.length ? post.productIds : p.brief.products.map((x) => x.id);
  for (const pid of ids) {
    const prod = p.brief.products.find((x) => String(x.id) === String(pid));
    const img = prod?.imageIds?.[0];
    if (img) return assetPath(p, img);
  }
  const any = p.assets.find((a) => a.role === 'product');
  return any ? assetPath(p, any.id) : null;
}

export const captionText = (post) => `${post.caption.trim()}\n\n${(post.hashtags || []).join(' ')}\n`.trimStart();

// ---------------------------------------------------------------- Phase 5: review
async function runReview(id, progress) {
  const p = await getProject(id);
  const analysis = requirePhase(p, 'analysis');
  const plan = requirePhase(p, 'plan');
  const gen = requirePhase(p, 'generate');
  const images = [], imageNotes = [];
  if (p.settings.llm !== 'demo') {
    for (const g of gen.posts) {
      const img = g.files.find((f) => f.kind === 'image');
      if (img) {
        images.push(await imageForLlm(path.join(projectDir(id), img.file), 768));
        imageNotes.push(`image ${images.length} = post ${g.id} (${g.format}, first slide)`);
      }
    }
  }
  progress('Reviewing posts against the brand and the facts…');
  const { system, prompt } = reviewPrompt({ plan, analysis, language: p.settings.language, imageNotes });
  const review = await callLlmJson({
    provider: p.settings.llm, system, prompt, images, temperature: 0.2, phase: 'review',
    onLog: logger(id), demo: () => demo.review(plan),
  });
  return review;
}
