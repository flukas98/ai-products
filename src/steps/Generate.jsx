import { useState } from 'react';
import { fileUrl } from '../api.js';
import { PhaseBar } from '../ui.jsx';

export default function Generate({ project, runPhase, goNext }) {
  const st = project.phases.generate;
  const plan = project.phases.plan.data;
  const ready = !!project.phases.prompts.data;
  const running = st.status === 'running';

  return (
    <div className="stack">
      <PhaseBar phase="generate" state={st} runLabel="Generate all posts" canRun={ready} onRun={() => runPhase('generate')}
        onApprove={goNext} approveLabel="Review posts →" />
      {!ready && <div className="alert warn">Write and check the prompts first.</div>}
      {st.data?.posts.map((g) => {
        const post = plan?.posts.find((x) => x.id === g.id);
        return <PostResult key={g.id} project={project} gen={g} post={post} disabled={running} onRegenerate={() => runPhase('generate', { postIds: [g.id] })} />;
      })}
    </div>
  );
}

export function PostResult({ project, gen, post, onRegenerate, disabled, children }) {
  const [copied, setCopied] = useState(false);
  const v = gen.generatedAt;
  const video = gen.files.find((f) => f.kind === 'video');
  const images = gen.files.filter((f) => f.kind === 'image');
  const caption = post ? `${post.caption}\n\n${(post.hashtags || []).join(' ')}` : '';
  const tall = gen.format === 'story' || gen.format === 'reel';

  return (
    <section className="card">
      <div className="row between wrap">
        <h2>Post {gen.id}: {post?.title} <span className={`badge fmt-${gen.format}`}>{gen.format}</span></h2>
        <div className="row gap">
          {onRegenerate && <button className="btn sm" disabled={disabled} onClick={onRegenerate}>↻ Regenerate this post</button>}
          <a className="btn sm primary" href={`/api/projects/${project.id}/posts/${gen.id}/export.zip`}>⬇ Download post (.zip)</a>
        </div>
      </div>
      {post && <p className="muted small"><b>Goal:</b> {post.goal} · {post.concept}</p>}
      {gen.warnings?.length > 0 && <div className="alert warn small">{gen.warnings.map((w, i) => <div key={i}>{w}</div>)}</div>}
      <div className={`media-row ${tall ? 'tall' : ''}`}>
        {video && (
          <figure className="media">
            <video src={fileUrl(project.id, video.file, v)} controls playsInline loop />
            <figcaption><a href={fileUrl(project.id, video.file, v)} download>⬇ reel.mp4</a> <span className="muted">{video.seconds}s</span></figcaption>
          </figure>
        )}
        {images.map((f) => (
          <figure key={f.file} className="media">
            <a href={fileUrl(project.id, f.file, v)} target="_blank" rel="noreferrer"><img src={fileUrl(project.id, f.file, v)} alt={`slide ${f.slide}`} loading="lazy" /></a>
            <figcaption><a href={fileUrl(project.id, f.file, v)} download>⬇ {f.file.split('/').pop()}</a></figcaption>
          </figure>
        ))}
      </div>
      {post && (
        <div className="caption-box">
          <div className="row between"><b className="small">Caption</b>
            <button className="btn ghost sm" onClick={() => { navigator.clipboard.writeText(caption); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>{copied ? 'Copied ✓' : 'Copy'}</button>
          </div>
          <pre>{caption}</pre>
        </div>
      )}
      {children}
    </section>
  );
}
