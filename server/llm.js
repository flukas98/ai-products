// Text + vision model providers behind one function: callLlmJson().
// gemini (free tier), ollama (free, local), anthropic (paid), demo (no AI).
import Anthropic from '@anthropic-ai/sdk';
import { config } from './config.js';

const TIMEOUT_MS = 180_000;

const RETRYABLE = [429, 500, 503];

async function postJson(url, body, headers = {}, waits = [5, 15, 30]) {
  // Free tiers often answer 429 (rate limit) or 500/503 (overloaded): retry with backoff.
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await res.text();
    if (res.ok) return JSON.parse(text);
    if (RETRYABLE.includes(res.status) && attempt < waits.length) {
      await new Promise((r) => setTimeout(r, waits[attempt] * 1000));
      continue;
    }
    const err = new Error(`HTTP ${res.status} from ${new URL(url).host}: ${text.slice(0, 400)}`);
    err.status = res.status;
    throw err;
  }
}

async function gemini({ system, prompt, images, temperature }) {
  if (!config.gemini.key) throw new Error('GEMINI_API_KEY is not set. Get a free key at https://aistudio.google.com/apikey and put it in .env');
  const parts = [{ text: prompt }, ...images.map((im) => ({ inline_data: { mime_type: im.mime, data: im.data } }))];
  const body = {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: 'user', parts }],
    generationConfig: { responseMimeType: 'application/json', temperature },
  };
  // Main model first, then fallbacks. Each gets two quick retries before moving on.
  const models = [...new Set([config.gemini.model, ...config.gemini.fallbackModels])];
  const failures = [];
  for (const model of models) {
    try {
      const data = await postJson(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, body, { 'x-goog-api-key': config.gemini.key }, [3, 8]);
      const cand = data.candidates?.[0];
      const text = cand?.content?.parts?.map((p) => p.text || '').join('') || '';
      if (!text) throw new Error(`Gemini returned no text (finishReason: ${cand?.finishReason || 'unknown'})`);
      return { text, model };
    } catch (e) {
      // Busy, rate-limited or unknown model: try the next one. Anything else (bad key, bad request) stops here.
      const hung = e.name === 'TimeoutError' || /fetch failed/.test(e.message);
      if (!hung && ![...RETRYABLE, 404].includes(e.status)) throw e;
      failures.push(`${model}: ${hung ? 'no response' : `HTTP ${e.status}`}`);
    }
  }
  throw new Error(`All Gemini models are busy or unavailable right now (${failures.join(', ')}). Wait a minute and run again, or switch to Ollama in the Brief settings.`);
}

async function ollama({ system, prompt, images, temperature }) {
  let data;
  try {
    data = await postJson(`${config.ollama.url}/api/chat`, {
      model: config.ollama.model,
      stream: false,
      format: 'json',
      options: { temperature },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: prompt, images: images.map((im) => im.data) },
      ],
    });
  } catch (e) {
    if (e.cause?.code === 'ECONNREFUSED' || /fetch failed/.test(e.message)) {
      throw new Error(`Ollama is not running at ${config.ollama.url}. Install it from https://ollama.com and run: ollama pull ${config.ollama.model}`);
    }
    throw e;
  }
  return { text: data.message?.content || '', model: config.ollama.model };
}

let anthropicClient;
async function anthropic({ system, prompt, images }) {
  if (!config.anthropic.key) throw new Error('ANTHROPIC_API_KEY is not set');
  anthropicClient ||= new Anthropic({ apiKey: config.anthropic.key });
  const content = [
    ...images.map((im) => ({ type: 'image', source: { type: 'base64', media_type: im.mime, data: im.data } })),
    { type: 'text', text: `${prompt}\n\nReply with the JSON object only.` },
  ];
  // Server-side fallback keeps the request alive if the primary model declines.
  const msg = await anthropicClient.beta.messages
    .stream({
      model: config.anthropic.model,
      max_tokens: 32000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium' },
      system,
      messages: [{ role: 'user', content }],
    })
    .finalMessage();
  if (msg.stop_reason === 'refusal') throw new Error(`Claude declined the request (${msg.stop_details?.category || 'no category'})`);
  const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  return { text, model: msg.model };
}

async function demo({ demo: make }) {
  await new Promise((r) => setTimeout(r, 400));
  return { text: JSON.stringify(make ? make() : {}), model: 'demo' };
}

const PROVIDERS = { gemini, ollama, anthropic, demo };

/** Extract the first JSON object/array from model text (handles ```json fences and chatter). */
export function parseJsonLoose(text) {
  const cleaned = text.replace(/```(?:json)?/gi, '').trim();
  try { return JSON.parse(cleaned); } catch { /* fall through */ }
  const start = cleaned.search(/[[{]/);
  if (start < 0) throw new Error('Model reply contained no JSON');
  const open = cleaned[start];
  const close = open === '{' ? '}' : ']';
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < cleaned.length; i++) {
    const c = cleaned[i];
    if (inStr) { esc = !esc && c === '\\'; if (c === '"' && !esc) inStr = false; if (c !== '\\') esc = false; continue; }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return JSON.parse(cleaned.slice(start, i + 1));
  }
  throw new Error('Model reply contained incomplete JSON');
}

/**
 * Call the selected LLM and return parsed JSON.
 * @param {object} o
 * @param {string} o.provider gemini|ollama|anthropic|demo
 * @param {string} o.system   system prompt
 * @param {string} o.prompt   user prompt
 * @param {{mime:string,data:string}[]} [o.images] base64 images (vision)
 * @param {() => object} [o.demo] generator used by the demo provider
 * @param {(entry:object)=>void} [o.onLog] receives the exact prompts for the recipe log
 */
export async function callLlmJson({ provider, system, prompt, images = [], temperature = 0.7, demo: make, onLog, phase }) {
  const fn = PROVIDERS[provider];
  if (!fn) throw new Error(`Unknown LLM provider "${provider}"`);
  let lastErr;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const p = attempt === 1 ? prompt : `${prompt}\n\nIMPORTANT: your previous reply was not valid JSON (${lastErr.message}). Return ONLY one valid JSON object.`;
    const started = Date.now();
    const { text, model } = await fn({ system, prompt: p, images, temperature, demo: make });
    onLog?.({ phase, provider, model, attempt, system, prompt: p, images: images.length, ms: Date.now() - started, reply: text.slice(0, 20000), at: new Date().toISOString() });
    try {
      return parseJsonLoose(text);
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`Model did not return valid JSON: ${lastErr.message}`);
}
