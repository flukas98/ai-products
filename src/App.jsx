import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import Project from './Project.jsx';
import { PHASE_LABELS } from './ui.jsx';

const EXAMPLE = {
  name: 'GymBeam HR — demo brief',
  brief: {
    brandName: 'GymBeam Hrvatska',
    instagram: '@gymbeamhr',
    website: 'https://gymbeam.hr',
    referenceLinks: [],
    products: [],
    audience: 'Active people 18–40 in Croatia: gym-goers, recreational athletes and beginners who want affordable supplements and healthy food.',
    goals: 'Grow engagement (saves, comments) and drive interest in purchasing promoted products in the webshop.',
    tone: 'Energetic, friendly, motivating; informal "ti" form; light humour.',
    notes: 'Add the products you want to promote (with a photo each) and upload the logo + 3–6 screenshots of recent @gymbeamhr posts before running the analysis.',
    postCount: 3,
    formats: ['carousel', 'image', 'reel'],
    reelSeconds: 20,
  },
};

function useHashRoute() {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  const m = hash.match(/^#\/p\/([a-z0-9-]+)/i);
  return m ? { projectId: m[1] } : {};
}

export default function App() {
  const { projectId } = useHashRoute();
  return projectId ? <Project key={projectId} id={projectId} /> : <ProjectList />;
}

function ProjectList() {
  const [projects, setProjects] = useState(null);
  const [error, setError] = useState('');
  const fileRef = useRef();

  const load = () => api.list().then(setProjects).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const open = (p) => { location.hash = `#/p/${p.id}`; };
  const act = (fn) => async (...a) => { setError(''); try { await fn(...a); } catch (e) { setError(e.message); } };

  return (
    <div className="page">
      <header className="topbar">
        <div className="brandmark"><span className="dot" /> Brand Content Studio</div>
        <div className="row gap">
          <button className="btn ghost" onClick={act(async () => open(await api.create(EXAMPLE)))}>Load example brief</button>
          <button className="btn ghost" onClick={() => fileRef.current.click()}>Import recipe (.zip)</button>
          <input ref={fileRef} type="file" accept=".zip,.json" hidden onChange={act(async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) open(await api.importZip(f)); })} />
          <button className="btn primary" onClick={act(async () => open(await api.create({ name: 'New brand' })))}>+ New project</button>
        </div>
      </header>

      <main className="container">
        <section className="hero">
          <h1>From a brand brief to finished Instagram posts</h1>
          <p className="muted">Brief → brand analysis → content plan → editable prompts → images, carousels, stories and reels → review → download. Every phase is saved, editable and repeatable.</p>
        </section>
        {error && <div className="alert error">{error}</div>}
        {!projects ? <p className="muted">Loading…</p> : projects.length === 0 ? (
          <div className="empty card">
            <h3>No projects yet</h3>
            <p className="muted">Start a new project or load the example brief to see the flow.</p>
          </div>
        ) : (
          <div className="grid cards">
            {projects.map((p) => (
              <div key={p.id} className="card project-card">
                <div className="row between">
                  <h3 className="clickable" onClick={() => open(p)}>{p.brandName || p.name}</h3>
                  <span className="muted small">{new Date(p.updatedAt).toLocaleString()}</span>
                </div>
                <p className="muted small">{p.name}</p>
                <div className="phase-dots">
                  {Object.entries(p.phases).map(([k, v]) => <span key={k} className={`pd ${v}`} title={`${PHASE_LABELS[k]}: ${v}`}>{PHASE_LABELS[k]}</span>)}
                </div>
                <div className="row gap mt">
                  <button className="btn primary sm" onClick={() => open(p)}>Open</button>
                  <button className="btn ghost sm" title="New run with the same inputs (brief, images, settings)" onClick={act(async () => open(await api.duplicate(p.id, false)))}>Re-run with same inputs</button>
                  <button className="btn ghost sm danger" onClick={act(async () => { if (confirm(`Delete "${p.brandName || p.name}"? This removes its files.`)) { await api.remove(p.id); load(); } })}>Delete</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
