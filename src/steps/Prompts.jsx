import { api } from '../api.js';
import { Area, Field, PhaseBar, useDraft } from '../ui.jsx';

export default function Prompts({ project, setProject, runPhase, goNext }) {
  const st = project.phases.prompts;
  const plan = project.phases.plan.data;
  const [draft, setDraft, dirty, clean] = useDraft(st.data);
  const save = async (extra = {}) => { const p = await api.savePhase(project.id, 'prompts', { data: dirty ? draft : undefined, ...extra }); clean(); setProject(p); };
  const setPost = (i, patch) => setDraft({ ...draft, posts: draft.posts.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const mismatch = draft && plan && plan.posts.some((p) => draft.posts.find((x) => x.id === p.id)?.slides.length !== p.slides.length);

  return (
    <div className="stack">
      <PhaseBar phase="prompts" state={st} runLabel="Write prompts" canRun={!!plan} onRun={() => runPhase('prompts')}
        dirty={dirty} onSave={() => save()}
        onApprove={async () => { await save({ approved: true }); goNext(); }} approveLabel="Submit prompts & generate →" />
      {mismatch && <div className="alert warn">The plan's slide count changed. Re-run this phase so every slide has a prompt.</div>}
      {draft?.posts.map((pp, i) => {
        const post = plan?.posts.find((x) => x.id === pp.id);
        return (
          <section key={pp.id} className="card">
            <div className="row between"><h2>Post {pp.id}: {post?.title}</h2><span className={`badge fmt-${post?.format}`}>{post?.format}</span></div>
            <Field label="Shared style (appended to every prompt of this post)" wide><Area value={pp.styleGuide} onChange={(v) => setPost(i, { styleGuide: v })} /></Field>
            {pp.slides.map((s, k) => {
              const setSlide = (patch) => setPost(i, { slides: pp.slides.map((x, m) => (m === k ? { ...x, ...patch } : x)) });
              const ps = post?.slides[k];
              return (
                <div key={k} className="prompt-row">
                  <div className="prompt-ctx">
                    <b>{k + 1}</b>
                    <div><div className="small"><b>{ps?.headline}</b></div><div className="muted small">{ps?.layout}</div></div>
                  </div>
                  <div className="grow">
                    <Field label="Image prompt" wide><Area className="mono" value={s.imagePrompt} onChange={(v) => setSlide({ imagePrompt: v })} /></Field>
                    {post?.format === 'reel' && project.settings.video === 'veo' && (
                      <Field label="Video prompt (Veo)" wide><Area className="mono" value={s.videoPrompt} onChange={(v) => setSlide({ videoPrompt: v })} /></Field>
                    )}
                  </div>
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
