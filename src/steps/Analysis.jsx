import { api } from '../api.js';
import { JsonEditor, PhaseBar, useDraft } from '../ui.jsx';

export default function Analysis({ project, setProject, runPhase, goNext }) {
  const st = project.phases.analysis;
  const [draft, setDraft, dirty, clean] = useDraft(st.data);
  const save = async (extra = {}) => { const p = await api.savePhase(project.id, 'analysis', { data: dirty ? draft : undefined, ...extra }); clean(); setProject(p); };

  return (
    <div className="stack">
      <PhaseBar phase="analysis" state={st} runLabel="Analyse brand" onRun={() => runPhase('analysis')}
        dirty={dirty} onSave={() => save()} onApprove={async () => { await save({ approved: true }); goNext(); }} approveLabel="Approve analysis & plan posts →" />
      {draft && (
        <>
          <section className="card">
            <h2>Brand at a glance</h2>
            <p>{draft.brandSummary}</p>
            <div className="swatches">
              {Object.entries(draft.colors || {}).map(([k, v]) => (
                <div key={k} className="swatch"><span style={{ background: v }} /><small>{k}<br /><code>{v}</code></small></div>
              ))}
            </div>
            <div className="split mt">
              <div>
                <h3>✅ Verified facts <span className="muted small">({draft.verifiedFacts?.length || 0})</span></h3>
                <ul className="facts">{(draft.verifiedFacts || []).map((f, i) => <li key={i}>{f.fact} <SourceLink s={f.source} /></li>)}</ul>
              </div>
              <div>
                <h3>💭 Assumptions <span className="muted small">({draft.assumptions?.length || 0})</span></h3>
                <ul className="facts">{(draft.assumptions || []).map((f, i) => <li key={i}>{f.assumption} <span className="muted small">— {f.basis}</span></li>)}</ul>
                {draft.unavailableSources?.length > 0 && (
                  <>
                    <h3>⛔ Unavailable sources</h3>
                    <ul className="facts">{draft.unavailableSources.map((f, i) => <li key={i}><code>{f.url}</code> <span className="muted small">— {f.reason}</span></li>)}</ul>
                  </>
                )}
              </div>
            </div>
          </section>
          <section className="card">
            <h2>Edit analysis</h2>
            <p className="muted small">Everything here feeds the next phases. Correct anything that is wrong before approving.</p>
            <JsonEditor value={draft} onChange={setDraft} />
          </section>
        </>
      )}
      {!draft && st.status !== 'running' && <div className="card empty"><p className="muted">Run the analysis to read the brand's website, shop, links and your uploaded images.</p></div>}
    </div>
  );
}

function SourceLink({ s }) {
  if (!s) return null;
  return /^https?:/.test(s) ? <a className="small" href={s} target="_blank" rel="noreferrer">source ↗</a> : <span className="muted small">— {s}</span>;
}
