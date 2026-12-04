// Delivery: ZIP with finished posts + the full recipe (inputs, settings, every phase output, every prompt sent).
// The same ZIP can be imported again to re-run the recipe with identical inputs.
import archiver from 'archiver';
import AdmZip from 'adm-zip';
import fs from 'node:fs';
import path from 'node:path';
import { projectDir, createProject, newId, PHASES } from './store.js';
import { captionText } from './pipeline.js';

const slug = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

function sourcesMarkdown(post, project) {
  const { brief, assets = [] } = project;
  const a = project.phases.analysis.data || {};
  const ids = (post.productIds || []).map(String);
  const products = ids.length ? brief.products.filter((x) => ids.includes(String(x.id))) : brief.products || [];
  const byId = (id) => assets.find((x) => x.id === id);
  const line = (x, what) => `- ${what}: ${x.name} (recipe/inputs/${x.file})`;
  const inputs = [
    ...assets.filter((x) => x.role === 'logo').map((x) => line(x, 'Logo, composited onto the post')),
    ...products.flatMap((pr) => (pr.imageIds || []).map(byId).filter(Boolean).map((x) => line(x, `Product photo (${pr.name}), composited onto the post`))),
    ...assets.filter((x) => x.role === 'instagram').map((x) => line(x, 'Instagram screenshot, style reference for the analysis')),
    ...assets.filter((x) => x.role === 'inspiration').map((x) => line(x, 'Inspiration image, style reference')),
  ];
  const links = [...new Set([brief.website, ...products.map((x) => x.url), ...(brief.referenceLinks || [])].filter(Boolean))];
  const list = (xs) => xs.join('\n') || '- none';
  return `
## Instagram profile
${brief.instagram || 'not given'}

## Sources
${list(links.map((u) => `- ${u}`))}

Verified facts the copy may use (nothing else is claimed):
${list((a.verifiedFacts || []).map((f) => `- ${f.fact} (source: ${f.source})`))}

## Input references
${list(inputs)}
`;
}

function postMarkdown(post, review, project) {
  const r = review?.posts?.find((x) => Number(x.id) === post.id);
  return `# Post ${post.id}: ${post.title}

- **Format:** ${post.format}
- **Goal:** ${post.goal}
- **Concept:** ${post.concept}
- **Why it fits the brand:** ${post.rationale}

## Slides
${post.slides.map((s, i) => `${i + 1}. **${s.headline}** — ${s.subtext}${s.cta ? ` [${s.cta}]` : ''} _(layout: ${s.layout})_`).join('\n')}

## Caption
${captionText(post)}
${sourcesMarkdown(post, project)}${r ? `\n## Review (score ${r.score}/10)\n${(r.checks || []).map((c) => `- ${c.pass ? '✅' : '⚠️'} ${c.name}: ${c.note}`).join('\n')}\n${(r.issues || []).map((x) => `- Issue: ${x}`).join('\n')}\n` : ''}`;
}

function analysisMarkdown(a) {
  if (!a) return '';
  const list = (xs, f) => (xs || []).map(f).join('\n') || '- none';
  return `# Brand analysis

${a.brandSummary}

**Positioning:** ${a.positioning}

## Audience
- Primary: ${a.audience?.primary}
- Secondary: ${a.audience?.secondary}
${list(a.audience?.insights, (x) => `- ${x}`)}

## Tone
${(a.tone?.adjectives || []).join(', ')}
- Do: ${(a.tone?.dos || []).join('; ')}
- Don't: ${(a.tone?.donts || []).join('; ')}

## Visual style
${Object.entries(a.visualStyle || {}).map(([k, v]) => `- ${k}: ${v}`).join('\n')}

## Colours
${Object.entries(a.colors || {}).map(([k, v]) => `- ${k}: ${v}`).join('\n')}

## Verified facts
${list(a.verifiedFacts, (f) => `- ${f.fact} — source: ${f.source}`)}

## Assumptions (not verified)
${list(a.assumptions, (f) => `- ${f.assumption} — based on: ${f.basis}`)}

## Unavailable sources
${list(a.unavailableSources, (f) => `- ${f.url}: ${f.reason}`)}

## Sources used
${list(a.sources, (f) => `- ${f.url} — ${f.usedFor}`)}
`;
}

function promptLogMarkdown(project) {
  return `# Prompts sent to the models (exact text)\n\n${project.log.map((l, i) => `## ${i + 1}. ${l.phase} — ${l.provider} / ${l.model} (attempt ${l.attempt}, ${l.images} images, ${l.ms} ms)\n\n### System\n\n\`\`\`\n${l.system}\n\`\`\`\n\n### User\n\n\`\`\`\n${l.prompt}\n\`\`\`\n`).join('\n')}`;
}

function readme(project) {
  return `Brand Content Studio export — ${project.brief.brandName}
Exported: ${new Date().toISOString()}

posts/      finished posts (images, reel.mp4, caption.txt, post.md with goal/format/rationale, Instagram profile, sources, inputs, review)
recipe/     everything needed to repeat the run:
  project.json   brief, settings (providers, seed, language), outputs of every phase, prompt log
  inputs/        uploaded logo, product photos, Instagram screenshots, inspiration
  analysis.md    brand analysis (verified facts vs assumptions, sources)
  generation-prompts.md  editable image/video prompts that were used
  llm-prompts.md exact system/user prompts sent to the LLM

To repeat: open the app, "Import recipe", select this ZIP, then re-run the phases
(or run: npm run recipe -- <this zip>). Results will be comparable, not pixel-identical.
Providers used: LLM=${project.settings.llm}, image=${project.settings.image}, video=${project.settings.video}, seed=${project.settings.seed}
`;
}

export function exportProject(project, res, { postId } = {}) {
  const dir = projectDir(project.id);
  const plan = project.phases.plan.data;
  const gen = project.phases.generate.data;
  const review = project.phases.review.data;
  const zip = archiver('zip', { zlib: { level: 6 } });
  zip.on('error', (e) => res.destroy(e));
  zip.pipe(res);

  for (const g of gen?.posts || []) {
    if (postId && g.id !== postId) continue;
    const post = plan?.posts.find((x) => x.id === g.id);
    if (!post) continue;
    const folder = `posts/post-${g.id}-${post.format}-${slug(post.title)}`;
    for (const f of g.files) {
      const abs = path.join(dir, f.file);
      if (fs.existsSync(abs)) zip.file(abs, { name: `${folder}/${path.basename(f.file)}` });
    }
    zip.append(captionText(post), { name: `${folder}/caption.txt` });
    zip.append(postMarkdown(post, review, project), { name: `${folder}/post.md` });
  }

  if (!postId) {
    zip.append(readme(project), { name: 'README.txt' });
    zip.append(JSON.stringify(project, null, 2), { name: 'recipe/project.json' });
    zip.append(analysisMarkdown(project.phases.analysis.data), { name: 'recipe/analysis.md' });
    zip.append(promptLogMarkdown(project), { name: 'recipe/llm-prompts.md' });
    const prompts = project.phases.prompts.data;
    if (prompts) {
      zip.append(prompts.posts.map((p) => `## Post ${p.id}\nStyle: ${p.styleGuide}\n\n${p.slides.map((s, i) => `### Slide ${i + 1}\nImage: ${s.imagePrompt}${s.videoPrompt ? `\nVideo: ${s.videoPrompt}` : ''}`).join('\n\n')}`).join('\n\n'), { name: 'recipe/generation-prompts.md' });
    }
    const inputs = path.join(dir, 'inputs');
    if (fs.existsSync(inputs)) zip.directory(inputs, 'recipe/inputs');
  }
  return zip.finalize();
}

/** Import an exported ZIP (or a bare project.json) as a new project. Generated media is not imported; re-run Generate. */
export async function importProject(buffer, { keepPhases = true } = {}) {
  let project, inputs = [];
  if (buffer[0] === 0x7b) {
    project = JSON.parse(buffer.toString('utf8'));
  } else {
    const zip = new AdmZip(buffer);
    const pj = zip.getEntry('recipe/project.json');
    if (!pj) throw new Error('Not a Brand Content Studio export (recipe/project.json missing)');
    project = JSON.parse(pj.getData().toString('utf8'));
    inputs = zip.getEntries().filter((e) => e.entryName.startsWith('recipe/inputs/') && !e.isDirectory);
  }
  project.id = newId();
  project.name = `${project.name} (imported)`;
  project.createdAt = project.updatedAt = new Date().toISOString();
  for (const ph of PHASES) {
    const keep = keepPhases && !['generate', 'review'].includes(ph);
    if (!keep) project.phases[ph] = { status: 'idle', message: '', data: null, error: null, stale: false, approved: false, updatedAt: null };
    else if (project.phases[ph].status === 'running') project.phases[ph].status = 'idle';
  }
  project.log = keepPhases ? project.log || [] : [];
  await createProject(project);
  const known = new Set(project.assets.map((a) => a.file));
  for (const e of inputs) {
    const name = path.basename(e.entryName);
    if (known.has(name)) fs.writeFileSync(path.join(projectDir(project.id), 'inputs', name), e.getData());
  }
  return project;
}
