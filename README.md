# Brand Content Studio

A repeatable **AI recipe** that turns a brand brief into finished Instagram posts: single images, carousels, story sequences and reels up to 60 s, each with a caption. Every phase is saved, editable by a human and repeatable with the same inputs.

```
Brief ─► 1 Analysis ─► 2 Plan ─► 3 Prompts ─► 4 Generate ─► 5 Review ─► Download (ZIP)
inputs   brand facts   posts      editable      images,       AI check    posts + full
         vs assumptions + captions image/video   reels         + fixes     recipe
```

It runs **free by default**: Google Gemini's free tier (or Ollama, fully offline) for text and vision, Pollinations for images, and ffmpeg for reels. Paid providers (Claude, Gemini image, Google Veo) are optional switches.

## Quick start

Requirements: **Node.js 20.19+**. ffmpeg comes bundled through `ffmpeg-static`.

```bash
npm install
cp .env.example .env        # Windows PowerShell: Copy-Item .env.example .env
# put a free Gemini key in .env:  GEMINI_API_KEY=...   (https://aistudio.google.com/apikey)
npm run dev                 # UI: http://localhost:5173   API: http://localhost:8787
```

With no keys at all you can still click through the whole flow using the **Demo** LLM and the **Brand gradient** image provider. The text is placeholder, but the compositing and reel rendering are real.

> If npm 11 warns that `sharp` / `ffmpeg-static` install scripts were not run, run `npm approve-scripts sharp ffmpeg-static` and then `npm rebuild`.

Production-style run (one process serving the built UI): `npm start` → http://localhost:8787

## Providers

| Purpose | Free | Paid (optional) |
|---|---|---|
| Analysis, plan, prompts, review (text + vision) | **Gemini** `gemini-flash-latest` (free key) · **Ollama** (local, e.g. `gemma3`) | **Claude** `claude-opus-5-5` |
| Backgrounds | **Pollinations** (`flux`; anonymous = 1 image / 45 s with a watermark, so a free key is recommended) · **Brand gradient** (offline) | **Gemini image**: also takes the product photo as a reference |
| Reels | **Motion slideshow** (ffmpeg: Ken Burns zoom + crossfades) | **Google Veo** 8 s clips, stitched together |

You pick providers per project on the Brief screen. Defaults come from `.env`. Free tiers change often: if one stops working, the app logs a warning and falls back to the brand gradient for that image instead of failing the run.

## How to use it

1. **Brief**: brand name, Instagram handle, website/webshop, reference links, logo, **screenshots of recent Instagram posts** (Instagram can't be read without a login), products with photos, target audience, end goal, number of posts and the format of each (or "let AI choose"), reel length, caption language.
2. **Analysis**: the app reads the website, the Shopify catalogue (if the site has one) and the reference links, plus the colours in the site's CSS, and sends all of it with your images to the LLM. The output separates **verified facts (with source URLs)** from **assumptions** and lists sources that couldn't be read. Everything is editable.
3. **Plan**: the posts. Each has a goal, format, concept, a rationale for why it fits the brand, slide texts, layouts, a caption and hashtags. Edit anything.
4. **Prompts**: the image prompts (and video prompts if you use Veo) for every slide. **This is the prompt you check and edit**; *Submit prompts & generate* starts generation.
5. **Generate**: a background per slide. The **real logo and real product photo** are composited on top (so packaging and labels stay 100% accurate), plus brand-coloured typography. Reels are rendered to 1080×1920 MP4. You can regenerate a single post.
6. **Review**: the LLM checks every post for invented facts, brand fit, goal/CTA, copy quality, and visual problems (it looks at the images). It can propose a fixed caption. Then **Download everything**.

Each phase has **Re-run**, **Save edits** and **Approve & continue**. If you change an earlier phase, later phases are marked *stale* rather than deleted.

## Repeating a run ("same inputs, similar content")

- **Re-run with same inputs** (project list) copies the brief, images and settings (including the seed) into a new project.
- **Export ZIP** contains `recipe/project.json` (inputs, settings, every phase output, the exact LLM prompts) and `recipe/inputs/`. **Import recipe** in the UI, or the CLI, recreates the project from it.
- Headless, no UI:

```bash
npm run recipe -- examples/brief.example.json            # brief file -> full run -> exports/<brand>.zip
npm run recipe -- exports/Brand-1234.zip --llm gemini     # repeat an exported recipe
npm run recipe -- <projectId> --from prompts              # resume an existing project from a phase
```

**What varies between runs:** the LLM wording and ideas, and the AI backgrounds (the same seed with Pollinations gives similar but not identical images). **What stays fixed:** the inputs, your edits (if you resume from a saved phase), the brand colours, the logo and product renders, the layouts, the formats and the sizes.

## Output

```
posts/post-1-carousel-<title>/slide-1.png … caption.txt  post.md   (4:5, 1080×1350)
posts/post-2-reel-<title>/reel.mp4 slide-*.png caption.txt post.md   (9:16, 1080×1920, 30 fps, H.264)
recipe/project.json  analysis.md  generation-prompts.md  llm-prompts.md  inputs/
```

Reels have no music. Add trending audio in the Instagram app, which is also what Instagram recommends.

## Project layout

```
server/
  index.js       REST API + static files
  pipeline.js    the recipe: one function per phase, background jobs, resumable state
  prompts.js     every LLM prompt (easy to read and tune)
  sources.js     website / Shopify / link reader, CSS colour extraction
  llm.js         gemini | ollama | anthropic | demo
  images.js      pollinations | gemini image | gradient
  compositor.js  slide layout: background + real product + logo + text (sharp)
  video.js       reels with ffmpeg (Ken Burns + crossfade) and optional Veo clips
  exporter.js    ZIP export and import
  store.js       file-based projects in data/projects/<id>/
  cli.js         headless runner
src/             React UI (Vite)
docs/RECIPE.md   phases: input → what it does → output; decisions and limitations
```

## Security and privacy

- Keys live only in `.env` (git-ignored) and are used only by the local server. Exports never contain keys.
- Uploaded images and generated media stay in `data/` on your machine. They are sent only to the providers you select.
- On Gemini's free tier, Google may use prompts to improve its products. Use Ollama if the data must stay local.
