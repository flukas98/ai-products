import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import { PHASES, PHASE_LABELS, Spinner } from './ui.jsx';
import Brief from './steps/Brief.jsx';
import Analysis from './steps/Analysis.jsx';
import Plan from './steps/Plan.jsx';
import Prompts from './steps/Prompts.jsx';
import Generate from './steps/Generate.jsx';
import Review from './steps/Review.jsx';

const TABS = ['brief', ...PHASES];
const LABELS = { brief: 'Brief', ...PHASE_LABELS };
const VIEWS = { brief: Brief, analysis: Analysis, plan: Plan, prompts: Prompts, generate: Generate, review: Review };
const HELP = {
  brief: 'Inputs: brand, links, images, products, audience, goals, formats.',
  analysis: 'Reads the website/shop/links + your images and separates verified facts from assumptions.',
  plan: 'Plans each post: goal, format, concept, slide texts and caption.',
  prompts: 'The prompts that will generate the visuals. Check and edit them before generating.',
  generate: 'Generates backgrounds, composites your real logo/product and text, renders reels.',
  review: 'AI review against brand and facts, then download everything.',
};

export default function Project({ id }) {
  const [project, setProject] = useState(null);
  const [providers, setProviders] = useState(null);
  const [tab, setTab] = useState(() => sessionStorage.getItem(`tab:${id}`) || 'brief');
  const [error, setError] = useState('');

  const refresh = useCallback(() => api.get(id).then(setProject).catch((e) => setError(e.message)), [id]);
  useEffect(() => { refresh(); api.providers().then(setProviders); }, [refresh]);
  useEffect(() => { try { sessionStorage.setItem(`tab:${id}`, tab); } catch { /* ignore */ } }, [id, tab]);

  const anyRunning = project && PHASES.some((p) => project.phases[p].status === 'running');
  useEffect(() => {
    if (!anyRunning) return;
    const t = setInterval(refresh, 1500);
    return () => clearInterval(t);
  }, [anyRunning, refresh]);

  if (error && !project) return <div className="page"><div className="container"><div className="alert error">{error}</div><a href="#/">← Back</a></div></div>;
  if (!project) return <div className="page"><div className="container"><Spinner /></div></div>;

  const View = VIEWS[tab];
  const runPhase = async (phase, body) => {
    setError('');
    try { setProject(await api.run(id, phase, body)); } catch (e) { setError(e.message); }
  };
  const goNext = async (fromTab) => {
    const next = TABS[TABS.indexOf(fromTab) + 1];
    if (!next) return;
    setTab(next);
    const st = project.phases[next];
    if ((!st?.data || st.stale) && st?.status !== 'running') await runPhase(next);
  };
  const tabState = (t) => {
    if (t === 'brief') return project.brief.brandName ? 'done' : 'idle';
    const s = project.phases[t];
    if (s.status === 'running') return 'running';
    if (s.status === 'error') return 'error';
    if (s.data && s.stale) return 'stale';
    if (s.approved) return 'approved';
    return s.data ? 'done' : 'idle';
  };

  return (
    <div className="page">
      <header className="topbar">
        <div className="row gap">
          <a href="#/" className="btn ghost sm">← Projects</a>
          <input className="title-input" value={project.name} onChange={(e) => setProject({ ...project, name: e.target.value })} onBlur={(e) => api.patch(id, { name: e.target.value })} />
        </div>
        <div className="row gap">
          <span className="muted small">LLM: <b>{project.settings.llm}</b> · Images: <b>{project.settings.image}</b> · Video: <b>{project.settings.video}</b></span>
          <a className="btn ghost sm" href={`/api/projects/${id}/export.zip`} title="Posts + recipe (inputs, settings, phase outputs, prompts)">⬇ Export ZIP</a>
        </div>
      </header>

      <nav className="stepper">
        {TABS.map((t, i) => (
          <button key={t} className={`step ${tab === t ? 'active' : ''} ${tabState(t)}`} onClick={() => setTab(t)}>
            <span className="num">{tabState(t) === 'running' ? <Spinner /> : i + 1}</span>
            <span>{LABELS[t]}</span>
          </button>
        ))}
      </nav>

      <main className="container">
        <p className="muted step-help">{HELP[tab]}</p>
        {error && <div className="alert error">{error}</div>}
        <View project={project} setProject={setProject} providers={providers} runPhase={runPhase} goNext={() => goNext(tab)} refresh={refresh} />
      </main>
    </div>
  );
}
