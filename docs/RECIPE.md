# The recipe: phases, inputs and outputs

Each phase reads the saved output of the earlier phases from `data/projects/<id>/project.json`, does one job, and saves its own output there. That is why a run can be stopped and resumed from any saved phase, edited by a human between phases, exported and repeated.

| # | Phase | Input | What it does | Output (passed on) | Human step |
|---|---|---|---|---|---|
| 0 | **Brief** | User | Collects brand, Instagram handle, website, reference links, logo, Instagram screenshots, inspiration images, products (+ photos, URLs, facts), audience, goal, post count, format per post, reel length, language, providers, seed | `brief`, `assets`, `settings` | Fill in |
| 1 | **Analysis** | brief + images | `sources.js` fetches the website, product pages and links, the Shopify `products.json` if available, and the most frequent CSS colours. Instagram is reported as unavailable (it needs a login). The LLM (vision) analyses sources + screenshots/logo/products with `prompts.js → analysisPrompt` | `analysis`: summary, positioning, audience, tone (do/don't), themes, visual style, colours (hex), **verified facts with source**, **assumptions with basis**, unavailable sources, sources used | Correct and approve |
| 2 | **Plan** | brief + analysis | `planPrompt`: one post per requested slot; each gets a goal, format, concept and rationale. Slides get headline/subtext/CTA/layout/visual description, plus a caption and hashtags in the chosen language. Rules: only verified facts, no invented quotes | `plan.posts[]` | Edit texts, formats, slides; approve |
| 3 | **Prompts** | plan + analysis (style) + settings | `promptsPrompt`: one text-to-image prompt per slide (no text, logos or product in the image, a calm lower third, brand palette), a shared style line per post, and video prompts for reels | `prompts.posts[].slides[].imagePrompt / videoPrompt` | **Check and edit the prompts, then submit** |
| 4 | **Generate** | prompts + plan + analysis colours + logo/product files + seed | `images.js` makes a background per slide. `compositor.js` lays the **original product photo**, the **original logo**, the brand-coloured headline, subtext, CTA and slide counter over it, inside Instagram safe zones. For reels, `video.js` renders zoom motion on the background under a static text layer, with crossfades (or Veo clips) | `output/post-N/*.png`, `reel.mp4`, `caption.txt`; per-post warnings | Regenerate single posts |
| 5 | **Review** | plan + analysis facts + first image of each post | `reviewPrompt`: checks facts / brand / goal / copy / visual, gives a 1–10 score and lists issues, and can return a corrected caption | `review.posts[]` | Apply the fixed caption or edit and regenerate |
| 6 | **Delivery** | everything | `exporter.js` builds a ZIP with the posts plus `recipe/` (project.json, inputs, analysis.md, generation-prompts.md, llm-prompts.md) | ZIP | Download / import elsewhere |

## Key decisions

- **Real product and logo are composited, not generated.** Free image models distort labels and logos, and the brief requires them to stay exact. The model only paints the scene. If you choose the paid Gemini image model, it can also draw the product from the reference photo ("AI draws it").
- **Text is rendered by the app, not by the image model.** It stays crisp, spelled correctly, in the brand colour and editable.
- **Facts vs assumptions are separate fields.** Prompts forbid claims that are not in `verifiedFacts`, and the review phase checks this again.
- **Instagram is not scraped.** Automated access needs a login and breaks Instagram's terms, so the user uploads screenshots and vision models read the style from them.
- **Reels are motion slideshows by default.** No free API produces reliable 30–60 s on-brand video. Veo can be switched on per project when a paid key exists.
- **Every LLM call is logged verbatim** (`project.log`, exported as `llm-prompts.md`), so the exact recipe behind a result can always be inspected.

## Limitations

- Anonymous Pollinations: about 1 image per 45 s per IP, lower resolution and a small watermark. The app waits and retries automatically, but a free key is recommended.
- Free-tier quotas and model aliases change. Model names are in `.env`.
- Website parsing is generic. JavaScript-only sites give the LLM less text, so add product URLs and facts in the brief.
- Reels are silent (add music in Instagram). Text is in one font family, Montserrat if installed, otherwise the system sans-serif.
- The Veo and Gemini-image integrations follow Google's public REST API but were not exercised without a paid key.

## Improving the recipe (learning from feedback)

- Store each approved or edited phase output next to the AI's original, so every human edit becomes a labelled pair (AI suggestion → approved version).
- After posting, import Instagram Insights per post (reach, saves, comments, shares, link clicks) with the post's goal, format and concept.
- Feed the most successful and the most heavily edited examples back into `planPrompt` / `promptsPrompt` as few-shot examples, and summarise recurring edits into brand "house rules" in the analysis.
- To check that a new recipe version is better: run old and new on the same saved briefs; compare the review scores, how much humans had to edit (edit distance before approval), and, for posts that were published, engagement per goal against the brand's baseline.
