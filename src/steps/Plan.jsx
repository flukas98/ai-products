import { api } from '../api.js';
import { Area, Field, PhaseBar, lines, unlines, useDraft } from '../ui.jsx';

export const GOALS = ['education', 'engagement', 'product', 'conversion', 'awareness'];
export const FORMATS = ['image', 'carousel', 'story', 'reel'];
export const LAYOUTS = ['hero-product', 'text-focus', 'full-bleed'];
const emptySlide = () => ({ headline: '', subtext: '', cta: '', layout: 'full-bleed', visual: '' });

export default function Plan({ project, setProject, runPhase, goNext }) {
  const st = project.phases.plan;
  const [draft, setDraft, dirty, clean] = useDraft(st.data);
  const save = async (extra = {}) => { const p = await api.savePhase(project.id, 'plan', { data: dirty ? draft : undefined, ...extra }); clean(); setProject(p); };
  const setPost = (i, patch) => setDraft({ ...draft, posts: draft.posts.map((p, j) => (j === i ? { ...p, ...patch } : p)) });

  return (
    <div className="stack">
      <PhaseBar phase="plan" state={st} runLabel="Plan posts" canRun={!!project.phases.analysis.data} onRun={() => runPhase('plan')}
        dirty={dirty} onSave={() => save()} onApprove={async () => { await save({ approved: true }); goNext(); }} approveLabel="Approve plan & write prompts →" />
      {!project.phases.analysis.data && <div className="alert warn">Run the brand analysis first.</div>}
      {draft?.posts.map((post, i) => (
        <section key={post.id} className="card post-card">
          <div className="row between">
            <h2>Post {post.id}: <input className="inline-title" value={post.title} onChange={(e) => setPost(i, { title: e.target.value })} /></h2>
            <span className={`badge fmt-${post.format}`}>{post.format}</span>
          </div>
          <div className="form-grid">
            <Field label="Format">
              <select value={post.format} onChange={(e) => setPost(i, { format: e.target.value, slides: e.target.value === 'image' ? post.slides.slice(0, 1) : post.slides })}>
                {FORMATS.map((f) => <option key={f}>{f}</option>)}
              </select>
            </Field>
            <Field label="Goal">
              <input list="goals" value={post.goal} onChange={(e) => setPost(i, { goal: e.target.value })} />
            </Field>
            {post.format === 'reel' && (
              <Field label="Length (s)"><input type="number" min={5} max={60} value={post.durationSeconds || 20} onChange={(e) => setPost(i, { durationSeconds: Number(e.target.value) })} /></Field>
            )}
            <Field label="Concept" wide><Area value={post.concept} onChange={(v) => setPost(i, { concept: v })} /></Field>
            <Field label="Why it fits the brand" wide><Area value={post.rationale} onChange={(v) => setPost(i, { rationale: v })} /></Field>
          </div>

          <h3>{post.format === 'reel' ? 'Scenes' : post.format === 'story' ? 'Frames' : 'Slides'}</h3>
          <div className="slides">
            {post.slides.map((s, k) => {
              const setSlide = (patch) => setPost(i, { slides: post.slides.map((x, m) => (m === k ? { ...x, ...patch } : x)) });
              return (
                <div key={k} className="slide-edit">
                  <div className="row between"><b>{k + 1}</b>
                    <div className="row gap">
                      <select value={s.layout} onChange={(e) => setSlide({ layout: e.target.value })}>{LAYOUTS.map((l) => <option key={l}>{l}</option>)}</select>
                      {post.slides.length > 1 && <button className="btn ghost sm" onClick={() => setPost(i, { slides: post.slides.filter((_, m) => m !== k) })}>✕</button>}
                    </div>
                  </div>
                  <input className="headline" placeholder="Headline (on image)" value={s.headline} onChange={(e) => setSlide({ headline: e.target.value })} />
                  <input placeholder="Subtext" value={s.subtext} onChange={(e) => setSlide({ subtext: e.target.value })} />
                  <input placeholder="CTA button (optional)" value={s.cta} onChange={(e) => setSlide({ cta: e.target.value })} />
                  <Area placeholder="What the picture shows" value={s.visual} onChange={(v) => setSlide({ visual: v })} />
                </div>
              );
            })}
            {post.format !== 'image' && post.slides.length < 10 && <button className="btn ghost add-slide" onClick={() => setPost(i, { slides: [...post.slides, emptySlide()] })}>+ Add</button>}
          </div>

          <div className="form-grid mt">
            <Field label="Caption" wide><Area rows={5} value={post.caption} onChange={(v) => setPost(i, { caption: v })} /></Field>
            <Field label="Hashtags" hint="Space or line separated" wide><Area value={lines(post.hashtags)} onChange={(v) => setPost(i, { hashtags: unlines(v.replace(/\s+/g, '\n')) })} /></Field>
          </div>
        </section>
      ))}
      <datalist id="goals">{GOALS.map((g) => <option key={g} value={g} />)}</datalist>
    </div>
  );
}
