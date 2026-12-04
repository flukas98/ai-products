import { api } from '../api.js';
import { PhaseBar } from '../ui.jsx';
import { PostResult } from './Generate.jsx';

export default function Review({ project, setProject, runPhase }) {
  const st = project.phases.review;
  const gen = project.phases.generate.data;
  const plan = project.phases.plan.data;
  const review = st.data;

  async function applyCaption(postId, caption) {
    const data = { ...plan, posts: plan.posts.map((p) => (p.id === postId ? { ...p, caption } : p)) };
    // Caption-only change: the generated media stays valid.
    setProject(await api.savePhase(project.id, 'plan', { data, keepLaterPhases: true }));
  }

  return (
    <div className="stack">
      <PhaseBar phase="review" state={st} runLabel="Run AI review" canRun={!!gen} onRun={() => runPhase('review')}
        extra={<a className="btn success" href={`/api/projects/${project.id}/export.zip`}>⬇ Download everything (posts + recipe)</a>} />
      {review?.summary && <div className="card"><b>Reviewer summary:</b> {review.summary}</div>}
      {gen?.posts.map((g) => {
        const post = plan?.posts.find((x) => x.id === g.id);
        const r = review?.posts?.find((x) => Number(x.id) === g.id);
        return (
          <PostResult key={g.id} project={project} gen={g} post={post}>
            {r && (
              <div className="review-box">
                <div className="row gap"><span className={`score s${Math.round(r.score / 2)}`}>{r.score}/10</span><b>AI review</b></div>
                <ul className="checks">
                  {(r.checks || []).map((c, i) => <li key={i} className={c.pass ? 'pass' : 'fail'}><b>{c.pass ? '✓' : '!'} {c.name}</b> — {c.note}</li>)}
                </ul>
                {r.issues?.length > 0 && <ul className="issues">{r.issues.map((x, i) => <li key={i}>{x}</li>)}</ul>}
                {r.fixedCaption && r.fixedCaption.trim() !== post?.caption.trim() && (
                  <div className="fix">
                    <b className="small">Suggested caption</b>
                    <pre>{r.fixedCaption}</pre>
                    <button className="btn sm" onClick={() => applyCaption(g.id, r.fixedCaption)}>Use suggested caption</button>
                  </div>
                )}
              </div>
            )}
          </PostResult>
        );
      })}
      {project.log?.length > 0 && (
        <details className="card">
          <summary><b>Recipe log</b> — exact prompts sent to the models ({project.log.length})</summary>
          {project.log.map((l, i) => (
            <details key={i} className="log-entry">
              <summary>{l.phase} · {l.provider}/{l.model} · {l.images} images · {(l.ms / 1000).toFixed(1)} s</summary>
              <pre>{l.system}</pre><pre>{l.prompt}</pre>
            </details>
          ))}
        </details>
      )}
    </div>
  );
}
