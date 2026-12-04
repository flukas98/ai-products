// All prompts used by the recipe live here, so the recipe is easy to read, review and tune.
// Each builder returns { system, prompt } and is logged verbatim into project.log for reproducibility.

const LANG = { hr: 'Croatian (hrvatski)', en: 'English' };
const j = (o) => JSON.stringify(o, null, 2);

export const FORMAT_RULES = `Formats:
- "image": one 4:5 feed image (1 slide).
- "carousel": 4:5 feed carousel with 3 to 6 slides; slide 1 is the hook, the last slide is the call to action.
- "story": 9:16 Instagram story sequence, 3 to 5 frames that work as one unit.
- "reel": 9:16 short video up to 60 s, built from 4 to 8 scenes (each scene = one slide with motion).`;

function briefBlock(brief) {
  return j({
    brandName: brief.brandName,
    instagram: brief.instagram,
    website: brief.website,
    referenceLinks: brief.referenceLinks,
    productsToPromote: (brief.products || []).map((p) => ({ id: p.id, name: p.name, description: p.description, url: p.url, hasPhoto: (p.imageIds || []).length > 0 })),
    targetAudience: brief.audience,
    goals: brief.goals,
    toneNotes: brief.tone,
    extraNotes: brief.notes,
  });
}

// ---------------------------------------------------------------- Phase 2: brand analysis
export function analysisPrompt({ brief, sources, imageNotes }) {
  const system = `You are a senior brand strategist and social media analyst.
You analyse a brand from the sources you are given and from the attached images (Instagram screenshots, logo, product photos, inspiration).
Rules:
- A "verified fact" must come from a provided source; cite its exact URL (or "uploaded image: <name>"). Never invent prices, product properties, awards, claims or quotes.
- Everything inferred (tone, audience, style) without a direct source goes into "assumptions" together with what it is based on.
- List every source that could not be read in "unavailableSources".
- Colours must be hex codes. Prefer colours seen in the logo/Instagram images and the site CSS; ignore generic greys unless the brand clearly uses them.
- Write in English (the analysis is internal); keep it concrete and specific to this brand.`;

  const prompt = `BRIEF (from the user):
${briefBlock(brief)}

FETCHED SOURCES:
${j(sources.pages.map((p) => ({ url: p.url, title: p.title, description: p.description, siteName: p.siteName, themeColor: p.themeColor, headings: p.headings.slice(0, 25), text: p.text })))}

SHOP CATALOGUE (if the site exposes one):
${j(sources.products.slice(0, 30))}

MOST FREQUENT COLOURS IN SITE CSS:
${j(sources.colors)}

UNAVAILABLE SOURCES:
${j(sources.unavailable)}

ATTACHED IMAGES (in order):
${imageNotes.length ? imageNotes.map((n, i) => `${i + 1}. ${n}`).join('\n') : 'none'}

Return ONE JSON object with exactly this shape:
${j({
  brandSummary: 'string, 2-4 sentences',
  positioning: 'string',
  audience: { primary: 'string', secondary: 'string', insights: ['string'] },
  tone: { adjectives: ['string'], dos: ['string'], donts: ['string'], languageNotes: 'string (formal/informal, emoji use, slang)' },
  themes: ['recurring content themes'],
  visualStyle: { photography: 'string', composition: 'string', typography: 'string', people: 'string', productPresentation: 'string' },
  colors: { primary: '#hex', secondary: '#hex', accent: '#hex', dark: '#hex', light: '#hex' },
  verifiedFacts: [{ fact: 'string', source: 'url or uploaded image name' }],
  assumptions: [{ assumption: 'string', basis: 'string' }],
  unavailableSources: [{ url: 'string', reason: 'string' }],
  sources: [{ url: 'string', usedFor: 'string' }],
  contentOpportunities: ['string'],
})}`;
  return { system, prompt };
}

// ---------------------------------------------------------------- Phase 3: content plan
export function planPrompt({ brief, analysis, language }) {
  const wanted = (brief.formats || []).slice(0, brief.postCount).map((f, i) => `Post ${i + 1}: ${f === 'auto' ? 'choose the best format' : f}`).join('\n');
  const system = `You are a creative director planning Instagram content for a real brand.
Rules:
- Stay true to the brand analysis (tone, colours, visual style). Add creativity, but the brand must stay recognisable.
- Use only verified facts for any claim, price or product property. If a fact is not verified, do not state it.
- Never invent quotes or endorsements from real people.
- Give each post a different goal (e.g. education, engagement/saves/comments, product presentation, purchase intent) unless the brief says otherwise.
- All copy the audience will see (headlines, subtext, CTA, caption, hashtags) must be in ${LANG[language] || language}.
- On-image text must be short: headline max 7 words, subtext max 14 words.
${FORMAT_RULES}`;

  const prompt = `BRIEF:
${briefBlock(brief)}

BRAND ANALYSIS:
${j(analysis)}

Plan exactly ${brief.postCount} posts.
${wanted}
${brief.formats?.includes('reel') || brief.formats?.includes('auto') ? `If a post is a reel, target about ${brief.reelSeconds} seconds total.` : ''}

Slide layouts you can use:
- "hero-product": product photo is the hero, text at the bottom.
- "text-focus": bold statement or tip over a calm brand background (good for education/carousels).
- "full-bleed": lifestyle scene fills the frame, small text at the bottom.

Return ONE JSON object:
${j({
  posts: [{
    id: 1,
    title: 'short internal name',
    goal: 'education | engagement | product | conversion | awareness',
    format: 'image | carousel | story | reel',
    concept: 'string',
    rationale: 'why this fits the brand and the goal (2-3 sentences)',
    productIds: ['ids from productsToPromote used in this post'],
    durationSeconds: 'number, reels only',
    slides: [{ headline: 'string', subtext: 'string', cta: 'string or empty', layout: 'hero-product | text-focus | full-bleed', visual: 'what the picture shows' }],
    caption: 'full Instagram caption with line breaks and a call to action',
    hashtags: ['#tag'],
  }],
})}`;
  return { system, prompt };
}

// ---------------------------------------------------------------- Phase 4: generation prompts
export function promptsPrompt({ plan, analysis, settings, brief }) {
  const overlay = settings.productPlacement === 'overlay';
  const system = `You write prompts for text-to-image models (Flux / Gemini image) and text-to-video models (Veo) that produce on-brand Instagram visuals.
Rules for every image prompt:
- Describe one concrete scene: subject, setting, lighting, camera/lens, mood, colour palette described in plain words (e.g. "deep chocolate brown, warm gold, burnt orange"). NEVER write hex codes or the words "colour palette"/"swatch": image models draw them as colour strips.
- NO text, letters, words, numbers, logos or watermarks in the image (text and logo are added later by the app).
${overlay ? '- The real product photo is composited later, so DO NOT draw the product or packaging. For "hero-product" slides leave a clean, uncluttered area in the upper-middle of the frame.' : '- The product photo is passed as a reference image; describe how the product is placed so its label and packaging stay exactly as in the reference.'}
- Every slide, including "text-focus", shows a real, recognisable scene from the brand's world (ingredients, kitchen, baking, table). For "text-focus" slides keep that scene out of focus (shallow depth of field) or dimly lit so text stays readable, but never an empty wall, plain texture or bare gradient.
- Bottom third of the frame must be calm and darker (text area).
- 40 to 90 words per prompt, English.
Video prompts (reels only) describe 8 s of camera motion and action for the same scene, also without text or logos.`;

  const prompt = `BRAND ANALYSIS (style reference):
${j({ visualStyle: analysis.visualStyle, colors: analysis.colors, tone: analysis.tone?.adjectives, brand: brief.brandName })}

CONTENT PLAN:
${j(plan.posts.map((p) => ({ id: p.id, format: p.format, concept: p.concept, slides: p.slides.map((s) => ({ layout: s.layout, visual: s.visual, headline: s.headline })) })))}

Return ONE JSON object:
${j({
  posts: [{
    id: 1,
    styleGuide: 'one sentence of shared style words appended to all prompts of this post for consistency (plain colour words, no hex codes)',
    slides: [{ imagePrompt: 'string', videoPrompt: 'string (reels only, else empty)' }],
  }],
})}
The number of slides per post must match the plan exactly.`;
  return { system, prompt };
}

// ---------------------------------------------------------------- Phase 6: review
export function reviewPrompt({ plan, analysis, language, imageNotes }) {
  const system = `You are a strict brand and compliance reviewer for Instagram content.
Check every post against the brand analysis. Be specific; quote the problematic text.
Checks to run for each post:
1. "facts": no invented prices, product properties, claims or quotes; everything factual is supported by verifiedFacts.
2. "brand": tone, colours and visual style match the brand.
3. "goal": the post clearly serves its stated goal and has a fitting call to action.
4. "copy": headlines are short and readable, caption is natural ${LANG[language] || language} without spelling errors.
5. "visual": (if images are attached) text is readable, logo/product are visible and not distorted, no stray AI text or artefacts.
If a fix is needed for the caption, provide the corrected full caption in "fixedCaption" (same language), otherwise "".`;

  const prompt = `BRAND ANALYSIS:
${j({ tone: analysis.tone, colors: analysis.colors, visualStyle: analysis.visualStyle, verifiedFacts: analysis.verifiedFacts })}

POSTS:
${j(plan.posts.map((p) => ({ id: p.id, goal: p.goal, format: p.format, slides: p.slides.map((s) => ({ headline: s.headline, subtext: s.subtext, cta: s.cta })), caption: p.caption, hashtags: p.hashtags })))}

ATTACHED IMAGES: ${imageNotes.length ? imageNotes.join('; ') : 'none'}

Return ONE JSON object:
${j({
  summary: 'string',
  posts: [{ id: 1, score: 'integer 1-10', checks: [{ name: 'facts|brand|goal|copy|visual', pass: true, note: 'string' }], issues: ['string'], fixedCaption: 'string or empty' }],
})}`;
  return { system, prompt };
}
