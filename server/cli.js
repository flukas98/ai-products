#!/usr/bin/env node
// Headless runner: executes the whole recipe without the UI (auto-approves each phase).
//   npm run recipe -- examples/brief.example.json
//   npm run recipe -- exports/MyBrand-content.zip --llm gemini --image pollinations
//   npm run recipe -- <projectId> --from plan          (resume an existing project from a phase)
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { ROOT } from './config.js';
import { PHASES, blankProject, createProject, getProject, updateProject, projectDir, newId } from './store.js';
import { startPhase } from './pipeline.js';
import { exportProject, importProject } from './exporter.js';

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const input = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));

if (!input) {
  console.log('Usage: npm run recipe -- <brief.json | export.zip | projectId> [--llm gemini|ollama|anthropic|demo] [--image pollinations|gemini|gradient] [--video slideshow|veo] [--from analysis|plan|prompts|generate|review]');
  process.exit(1);
}

let project;
if (fs.existsSync(input) && input.endsWith('.zip')) {
  project = await importProject(await fsp.readFile(input), { keepPhases: !!flag('from') });
} else if (fs.existsSync(input)) {
  // A brief file: { name?, brief: {...}, settings?: {...}, assets?: [{ path, role, product? }] }
  const spec = JSON.parse(await fsp.readFile(input, 'utf8'));
  project = blankProject(spec.name || spec.brief?.brandName);
  Object.assign(project.brief, spec.brief || {});
  Object.assign(project.settings, spec.settings || {});
  project.brief.products = (project.brief.products || []).map((p, i) => ({ id: String(p.id ?? i + 1), imageIds: [], ...p }));
  await createProject(project);
  for (const a of spec.assets || []) {
    const src = path.resolve(path.dirname(input), a.path);
    const asset = { id: newId(), file: `${a.role}-${newId(6)}${path.extname(src).toLowerCase()}`, role: a.role, name: path.basename(src), productId: a.product ? String(a.product) : null };
    await fsp.copyFile(src, path.join(projectDir(project.id), 'inputs', asset.file));
    project.assets.push(asset);
    const prod = project.brief.products.find((x) => x.id === asset.productId);
    if (prod) prod.imageIds.push(asset.id);
  }
  await updateProject(project.id, () => project);
} else {
  project = await getProject(input);
}

const overrides = Object.fromEntries(['llm', 'image', 'video'].map((k) => [k, flag(k)]).filter(([, v]) => v));
if (Object.keys(overrides).length) project = await updateProject(project.id, (p) => { Object.assign(p.settings, overrides); });

console.log(`Project ${project.id} — ${project.brief.brandName} (llm=${project.settings.llm}, image=${project.settings.image}, video=${project.settings.video})`);
const from = PHASES.indexOf(flag('from') || 'analysis');
for (const phase of PHASES.slice(Math.max(0, from))) {
  const t = Date.now();
  process.stdout.write(`▶ ${phase}… `);
  const timer = setInterval(async () => {
    const p = await getProject(project.id).catch(() => null);
    if (p?.phases[phase].message) process.stdout.write(`\n   ${p.phases[phase].message}`);
  }, 5000);
  await startPhase(project.id, phase).job;
  clearInterval(timer);
  const p = await getProject(project.id);
  if (p.phases[phase].status !== 'done') {
    console.error(`\n✖ ${phase} failed: ${p.phases[phase].error}`);
    process.exit(2);
  }
  console.log(`done in ${((Date.now() - t) / 1000).toFixed(1)} s`);
}

const final = await getProject(project.id);
for (const g of final.phases.generate.data.posts) for (const w of g.warnings) console.warn(`  ⚠ post ${g.id}: ${w}`);
await fsp.mkdir(path.join(ROOT, 'exports'), { recursive: true });
const out = path.join(ROOT, 'exports', `${(final.brief.brandName || 'brand').replace(/[^\w-]+/g, '_')}-${final.id}.zip`);
const sink = fs.createWriteStream(out);
const pass = new PassThrough();
pass.pipe(sink);
await exportProject(final, pass);
await new Promise((r) => sink.on('finish', r));
console.log(`\n✔ Export: ${out}\n  Open the project in the UI: http://localhost:5173/#/p/${final.id}`);
