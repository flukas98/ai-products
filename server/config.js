import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export const ROOT = path.resolve(here, '..');
export const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
export const PROJECTS_DIR = path.join(DATA_DIR, 'projects');

const env = (k, d = '') => (process.env[k] ?? '').trim() || d;

export const config = {
  port: Number(env('API_PORT', '8787')),
  defaults: {
    llm: env('DEFAULT_LLM', 'gemini'),
    image: env('DEFAULT_IMAGE', 'pollinations'),
    video: env('DEFAULT_VIDEO', 'slideshow'),
  },
  gemini: {
    key: env('GEMINI_API_KEY'),
    model: env('GEMINI_MODEL', 'gemini-flash-latest'),
    // Tried in order when the main model is overloaded (503) or rate limited (429).
    fallbackModels: env('GEMINI_FALLBACK_MODELS', 'gemini-flash-lite-latest,gemini-3.5-flash,gemini-3.5-flash-lite,gemini-3.6-flash')
      .split(',').map((s) => s.trim()).filter(Boolean),
    imageModel: env('GEMINI_IMAGE_MODEL', 'gemini-2.5-flash-image'),
    veoModel: env('VEO_MODEL', 'veo-3.1-fast-generate-preview'),
  },
  pollinations: {
    key: env('POLLINATIONS_API_KEY'),
    model: env('POLLINATIONS_MODEL', 'flux'),
  },
  ollama: {
    url: env('OLLAMA_URL', 'http://localhost:11434'),
    model: env('OLLAMA_MODEL', 'gemma3'),
  },
  anthropic: {
    key: env('ANTHROPIC_API_KEY'),
    model: env('ANTHROPIC_MODEL', 'claude-opus-5-5'),
  },
};

/** What the UI can offer. `ready` = configured; `free` = no payment needed. */
export function providerCatalog() {
  return {
    llm: [
      { id: 'gemini', label: `Google Gemini (${config.gemini.model})`, free: true, ready: !!config.gemini.key, vision: true, hint: 'Free key: aistudio.google.com/apikey → GEMINI_API_KEY' },
      { id: 'ollama', label: `Ollama local (${config.ollama.model})`, free: true, ready: true, vision: true, hint: 'Install ollama.com and pull the model; runs offline' },
      { id: 'anthropic', label: `Anthropic Claude (${config.anthropic.model})`, free: false, ready: !!config.anthropic.key, vision: true, hint: 'Paid: ANTHROPIC_API_KEY' },
      { id: 'demo', label: 'Demo (no AI, placeholder text)', free: true, ready: true, vision: false, hint: 'Only to try the UI' },
    ],
    image: [
      { id: 'pollinations', label: `Pollinations (${config.pollinations.model})`, free: true, ready: true, refs: false, hint: config.pollinations.key ? 'Using your Pollinations key' : 'Anonymous: 1 image / 45 s, watermark. Free key: enter.pollinations.ai' },
      { id: 'gemini', label: `Gemini image (${config.gemini.imageModel})`, free: false, ready: !!config.gemini.key, refs: true, hint: 'Needs billing on the Gemini key; uses product photos as references' },
      { id: 'gradient', label: 'Brand gradient (no AI, offline)', free: true, ready: true, refs: false, hint: 'Clean brand-colour background' },
    ],
    video: [
      { id: 'slideshow', label: 'Motion slideshow (ffmpeg, free)', free: true, ready: true, hint: 'Ken Burns motion + transitions from the generated slides' },
      { id: 'veo', label: `Google Veo (${config.gemini.veoModel})`, free: false, ready: !!config.gemini.key, hint: 'Paid; 8 s AI clips stitched together' },
    ],
  };
}
