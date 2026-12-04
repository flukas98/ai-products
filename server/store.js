// File-based project storage. Every phase result is written to data/projects/<id>/project.json,
// so work survives restarts and can resume from the last saved phase.
import fs from 'node:fs/promises';
import fssync from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { PROJECTS_DIR, config } from './config.js';

export const PHASES = ['analysis', 'plan', 'prompts', 'generate', 'review'];

export const newId = (n = 8) => crypto.randomBytes(n).toString('hex').slice(0, n);

export const projectDir = (id) => {
  if (!/^[a-z0-9-]+$/i.test(id)) throw new Error('Invalid project id');
  return path.join(PROJECTS_DIR, id);
};
const projectFile = (id) => path.join(projectDir(id), 'project.json');

const emptyPhase = () => ({ status: 'idle', message: '', data: null, error: null, stale: false, approved: false, updatedAt: null });

export function blankProject(name = 'New brand') {
  const now = new Date().toISOString();
  return {
    id: newId(),
    name,
    createdAt: now,
    updatedAt: now,
    settings: {
      llm: config.defaults.llm,
      image: config.defaults.image,
      video: config.defaults.video,
      language: 'hr',
      seed: Math.floor(Math.random() * 1_000_000),
      productPlacement: 'overlay', // overlay = real photo composited (exact); ai = image model draws it (needs refs-capable model); none
    },
    brief: {
      brandName: '',
      instagram: '',
      website: '',
      referenceLinks: [],
      products: [],
      audience: '',
      goals: '',
      tone: '',
      notes: '',
      postCount: 3,
      formats: ['auto', 'auto', 'auto'],
      reelSeconds: 20,
    },
    assets: [],
    phases: Object.fromEntries(PHASES.map((p) => [p, emptyPhase()])),
    log: [],
  };
}

// Serialize writes per project so concurrent jobs never clobber each other.
const locks = new Map();
function withLock(id, fn) {
  const prev = locks.get(id) || Promise.resolve();
  const next = prev.then(fn, fn);
  locks.set(id, next.catch(() => {}));
  return next;
}

async function writeJson(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data, null, 2));
  await fs.rename(tmp, file);
}

export async function createProject(project) {
  await fs.mkdir(path.join(projectDir(project.id), 'inputs'), { recursive: true });
  await writeJson(projectFile(project.id), project);
  return project;
}

export async function getProject(id) {
  const raw = await fs.readFile(projectFile(id), 'utf8');
  return JSON.parse(raw);
}

export async function listProjects() {
  if (!fssync.existsSync(PROJECTS_DIR)) return [];
  const ids = await fs.readdir(PROJECTS_DIR);
  const out = [];
  for (const id of ids) {
    try {
      const p = await getProject(id);
      out.push({
        id: p.id,
        name: p.name,
        brandName: p.brief.brandName,
        updatedAt: p.updatedAt,
        phases: Object.fromEntries(PHASES.map((ph) => [ph, p.phases[ph].status])),
      });
    } catch { /* skip broken folders */ }
  }
  return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** Atomically read-modify-write a project. `mutator` may mutate in place or return a new object. */
export function updateProject(id, mutator) {
  return withLock(id, async () => {
    const p = await getProject(id);
    const res = (await mutator(p)) || p;
    res.updatedAt = new Date().toISOString();
    await writeJson(projectFile(id), res);
    return res;
  });
}

export async function deleteProject(id) {
  await fs.rm(projectDir(id), { recursive: true, force: true });
}

/** On boot, phases left "running" by a crash are marked so the user can re-run them. */
export async function recoverInterrupted() {
  if (!fssync.existsSync(PROJECTS_DIR)) return;
  for (const id of await fs.readdir(PROJECTS_DIR)) {
    try {
      await updateProject(id, (p) => {
        for (const ph of PHASES) {
          if (p.phases[ph]?.status === 'running') {
            p.phases[ph].status = 'error';
            p.phases[ph].error = 'Interrupted (server restarted). Run this phase again.';
          }
        }
      });
    } catch { /* ignore */ }
  }
}

export const assetPath = (project, assetId) => {
  const a = project.assets.find((x) => x.id === assetId);
  return a ? path.join(projectDir(project.id), 'inputs', a.file) : null;
};
