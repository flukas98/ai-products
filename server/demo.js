// Placeholder outputs for the "demo" provider: lets anyone click through the whole flow with no AI key.
// Everything is clearly marked [DEMO] so it is never mistaken for real brand analysis.

export function analysis(brief, sources) {
  const top = sources.colors.map((c) => c.hex);
  return {
    brandSummary: `[DEMO] Placeholder analysis for ${brief.brandName}. Choose Gemini, Ollama or Claude in Settings for a real analysis.`,
    positioning: '[DEMO] not analysed',
    audience: { primary: brief.audience || '[DEMO] not analysed', secondary: '', insights: [] },
    tone: { adjectives: ['energetic', 'friendly'], dos: ['Speak directly to the reader'], donts: ['Make health claims'], languageNotes: '[DEMO]' },
    themes: ['[DEMO] product tips', '[DEMO] community'],
    visualStyle: { photography: '[DEMO] bright, clean product shots', composition: 'centered', typography: 'bold sans-serif', people: 'optional', productPresentation: 'packshot on clean background' },
    colors: { primary: top[0] || '#1f2937', secondary: top[1] || '#374151', accent: top[2] || '#f97316', dark: '#0b0f19', light: '#ffffff' },
    verifiedFacts: sources.pages.map((p) => ({ fact: `Page title: ${p.title}`, source: p.url })).slice(0, 5),
    assumptions: [{ assumption: '[DEMO] tone and audience are placeholders', basis: 'demo provider' }],
    unavailableSources: [],
    sources: sources.pages.map((p) => ({ url: p.url, usedFor: 'title' })),
    contentOpportunities: ['[DEMO] how-to carousel', '[DEMO] product reel'],
  };
}

export function plan(brief, language) {
  const hr = language === 'hr';
  const prods = brief.products || [];
  const formats = ['carousel', 'image', 'reel', 'story'];
  return {
    posts: Array.from({ length: brief.postCount }, (_, i) => {
      const prod = prods[i % Math.max(1, prods.length)];
      const name = prod?.name || brief.brandName;
      const format = brief.formats?.[i] && brief.formats[i] !== 'auto' ? brief.formats[i] : formats[i % formats.length];
      const n = format === 'image' ? 1 : 4;
      return {
        id: i + 1,
        title: `[DEMO] ${format} ${i + 1}`,
        goal: ['education', 'product', 'engagement'][i % 3],
        format,
        concept: `[DEMO] ${format} featuring ${name}`,
        rationale: '[DEMO] placeholder rationale',
        productIds: prod ? [prod.id] : [],
        durationSeconds: brief.reelSeconds,
        slides: Array.from({ length: n }, (_, k) => ({
          headline: hr ? `Demo naslov ${k + 1}` : `Demo headline ${k + 1}`,
          subtext: hr ? `Kratki podnaslov za ${name}` : `Short subline for ${name}`,
          cta: k === n - 1 ? (hr ? 'Saznaj više' : 'Learn more') : '',
          layout: k === 0 ? 'hero-product' : k % 2 ? 'text-focus' : 'full-bleed',
          visual: 'clean studio scene in brand colours',
        })),
        caption: hr ? `[DEMO] Opis objave za ${name}.\n\nSpremi objavu za kasnije!` : `[DEMO] Caption for ${name}.\n\nSave this post for later!`,
        hashtags: ['#demo', `#${(brief.brandName || 'brand').replace(/\W+/g, '').toLowerCase()}`],
      };
    }),
  };
}

export function prompts(planData, analysisData) {
  const c = analysisData.colors || {};
  return {
    posts: planData.posts.map((p) => ({
      id: p.id,
      styleGuide: `soft studio light, ${c.primary || ''} and ${c.accent || ''} palette, premium minimal look`,
      slides: p.slides.map((s) => ({
        imagePrompt: `${s.visual}, abstract textured background, soft gradient light, empty space in the centre, calm dark lower third, no text, no logo`,
        videoPrompt: p.format === 'reel' ? 'slow dolly-in through soft light, gentle particles, no text' : '',
      })),
    })),
  };
}

export function review(planData) {
  return {
    summary: '[DEMO] No real review was done. Use a real LLM provider to check facts, brand fit and copy.',
    posts: planData.posts.map((p) => ({
      id: p.id, score: 0,
      checks: ['facts', 'brand', 'goal', 'copy', 'visual'].map((name) => ({ name, pass: false, note: '[DEMO] not checked' })),
      issues: ['[DEMO] review skipped'], fixedCaption: '',
    })),
  };
}
