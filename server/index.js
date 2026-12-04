import express from 'express';
import multer from 'multer';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { config, providerCatalog, PROJECTS_DIR, ROOT } from './config.js';
import { PHASES, blankProject, createProject, getProject, listProjects, updateProject, deleteProject, recoverInterrupted, projectDir, newId } from './store.js';
import { startPhase } from './pipeline.js';
import { exportProject, importProject } from './exporter.js';

const app = express();
app.use(express.json({ limit: '5mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /^image\/(png|jpe?g|webp|gif|avif)$/i.test(file.mimetype)),
});

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const ROLES = ['logo', 'product', 'instagram', 'inspiration'];

app.get('/api/providers', (_req, res) => res.json(providerCatalog()));

app.get('/api/projects', wrap(async (_req, res) => res.json(await listProjects())));

app.post('/api/projects', wrap(async (req, res) => {
  const p = blankProject(req.body?.name || 'New brand');
  if (req.body?.brief) Object.assign(p.brief, req.body.brief);
  if (req.body?.settings) Object.assign(p.settings, req.body.settings);
  res.json(await createProject(p));
}));

app.get('/api/projects/:id', wrap(async (req, res) => res.json(await getProject(req.params.id))));

app.patch('/api/projects/:id', wrap(async (req, res) => {
  const { name, brief, settings } = req.body || {};
  res.json(await updateProject(req.params.id, (p) => {
    if (name !== undefined) p.name = String(name).slice(0, 120);
    if (settings) Object.assign(p.settings, settings);
    if (brief) {
      const changed = JSON.stringify({ ...p.brief, ...brief }) !== JSON.stringify(p.brief);
      Object.assign(p.brief, brief);
      p.brief.postCount = Math.max(1, Math.min(6, Number(p.brief.postCount) || 3));
      p.brief.reelSeconds = Math.max(5, Math.min(60, Number(p.brief.reelSeconds) || 20));
      if (changed) for (const ph of PHASES) if (p.phases[ph].data) p.phases[ph].stale = true;
    }
  }));
}));

app.delete('/api/projects/:id', wrap(async (req, res) => {
  await deleteProject(req.params.id);
  res.json({ ok: true });
}));

app.post('/api/projects/:id/duplicate', wrap(async (req, res) => {
  const src = await getProject(req.params.id);
  const copy = structuredClone(src);
  copy.id = newId();
  copy.name = `${src.name} (copy)`;
  copy.createdAt = copy.updatedAt = new Date().toISOString();
  const keep = new Set(req.body?.keepPhases ? ['analysis', 'plan', 'prompts'] : []);
  for (const ph of PHASES) if (!keep.has(ph)) copy.phases[ph] = blankProject().phases[ph];
  if (!keep.size) copy.log = [];
  await createProject(copy);
  await fsp.cp(path.join(projectDir(src.id), 'inputs'), path.join(projectDir(copy.id), 'inputs'), { recursive: true });
  res.json(copy);
}));

app.post('/api/projects/:id/assets', upload.single('file'), wrap(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Upload a PNG, JPG, WEBP or GIF image (max 25 MB).' });
  const role = ROLES.includes(req.body.role) ? req.body.role : 'inspiration';
  const ext = (path.extname(req.file.originalname) || `.${req.file.mimetype.split('/')[1]}`).toLowerCase().replace('.jpeg', '.jpg');
  const asset = { id: newId(), file: `${role}-${newId(6)}${ext}`, role, name: req.file.originalname, mime: req.file.mimetype, productId: req.body.productId || null };
  const dir = path.join(projectDir(req.params.id), 'inputs');
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(path.join(dir, asset.file), req.file.buffer);
  const p = await updateProject(req.params.id, (p) => {
    if (role === 'logo') p.assets = p.assets.filter((a) => a.role !== 'logo'); // one logo
    p.assets.push(asset);
    if (asset.productId) {
      const prod = p.brief.products.find((x) => x.id === asset.productId);
      if (prod) prod.imageIds = [...(prod.imageIds || []), asset.id];
    }
  });
  res.json(p);
}));

app.delete('/api/projects/:id/assets/:assetId', wrap(async (req, res) => {
  const p = await updateProject(req.params.id, (p) => {
    const a = p.assets.find((x) => x.id === req.params.assetId);
    if (a) fs.rmSync(path.join(projectDir(p.id), 'inputs', a.file), { force: true });
    p.assets = p.assets.filter((x) => x.id !== req.params.assetId);
    for (const prod of p.brief.products) prod.imageIds = (prod.imageIds || []).filter((x) => x !== req.params.assetId);
  });
  res.json(p);
}));

// Save user edits of a phase output (the human-in-the-loop step) and/or approve it.
app.put('/api/projects/:id/phases/:phase', wrap(async (req, res) => {
  const { phase } = req.params;
  if (!PHASES.includes(phase)) return res.status(404).json({ error: 'Unknown phase' });
  const { data, approved, keepLaterPhases } = req.body || {};
  res.json(await updateProject(req.params.id, (p) => {
    if (data !== undefined) {
      p.phases[phase].data = data;
      p.phases[phase].edited = true;
      if (!keepLaterPhases) for (const later of PHASES.slice(PHASES.indexOf(phase) + 1)) if (p.phases[later].data) p.phases[later].stale = true;
    }
    if (approved !== undefined) p.phases[phase].approved = !!approved;
  }));
}));

app.post('/api/projects/:id/phases/:phase/run', wrap(async (req, res) => {
  await getProject(req.params.id); // 404 early
  const postIds = Array.isArray(req.body?.postIds) ? req.body.postIds.map(Number) : undefined;
  await startPhase(req.params.id, req.params.phase, { postIds }).started; // respond once status is "running"
  res.json(await getProject(req.params.id));
}));

app.get('/api/projects/:id/export.zip', wrap(async (req, res) => {
  const p = await getProject(req.params.id);
  res.attachment(`${(p.brief.brandName || p.name).replace(/[^\w-]+/g, '_')}-content.zip`);
  await exportProject(p, res);
}));

app.get('/api/projects/:id/posts/:postId/export.zip', wrap(async (req, res) => {
  const p = await getProject(req.params.id);
  res.attachment(`${(p.brief.brandName || p.name).replace(/[^\w-]+/g, '_')}-post-${req.params.postId}.zip`);
  await exportProject(p, res, { postId: Number(req.params.postId) });
}));

app.post('/api/import', express.raw({ type: '*/*', limit: '300mb' }), wrap(async (req, res) => {
  if (!req.body?.length) return res.status(400).json({ error: 'Empty upload' });
  res.json(await importProject(req.body, { keepPhases: req.query.inputsOnly !== '1' }));
}));

// Generated media and uploaded inputs.
app.use('/files', express.static(PROJECTS_DIR, { fallthrough: false, maxAge: 0 }));

// Production: serve the built React app.
const dist = path.join(ROOT, 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^(?!\/api|\/files).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use((err, _req, res, _next) => {
  const status = err.code === 'ENOENT' ? 404 : err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status === 404 ? 'Not found' : err.message });
});

await fsp.mkdir(PROJECTS_DIR, { recursive: true });
await recoverInterrupted();
app.listen(config.port, () => {
  const cat = providerCatalog();
  console.log(`Brand Content Studio API on http://localhost:${config.port}`);
  console.log(`  LLM providers ready: ${cat.llm.filter((x) => x.ready).map((x) => x.id).join(', ')}`);
  if (!config.gemini.key && !config.anthropic.key) console.log('  Tip: add a free GEMINI_API_KEY to .env (https://aistudio.google.com/apikey) or use Ollama.');
});
