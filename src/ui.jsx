import { useEffect, useRef, useState } from 'react';

export const PHASES = ['analysis', 'plan', 'prompts', 'generate', 'review'];
export const PHASE_LABELS = { analysis: 'Analysis', plan: 'Plan', prompts: 'Prompts', generate: 'Generate', review: 'Review' };

export const clone = (x) => (x == null ? x : structuredClone(x));
export const lines = (arr) => (arr || []).join('\n');
export const unlines = (s) => s.split('\n').map((x) => x.trim()).filter(Boolean);

export function Spinner() { return <span className="spinner" aria-label="working" />; }

export function Field({ label, hint, children, wide }) {
  return (
    <label className={`field ${wide ? 'wide' : ''}`}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

/** Textarea that grows with its content. */
export function Area({ value, onChange, rows = 2, ...rest }) {
  const ref = useRef();
  useEffect(() => {
    const el = ref.current;
    if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 2}px`; }
  }, [value]);
  return <textarea ref={ref} rows={rows} value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...rest} />;
}

/** Status, run button, errors, staleness and approval for one phase. */
export function PhaseBar({ phase, state, onRun, runLabel, canRun = true, dirty, onSave, onApprove, approveLabel, extra }) {
  const running = state.status === 'running';
  return (
    <div className="phasebar">
      <div className="row gap wrap">
        <button className="btn primary" disabled={running || !canRun} onClick={onRun}>
          {running ? <><Spinner /> Working…</> : state.data ? `Re-run ${PHASE_LABELS[phase].toLowerCase()}` : runLabel}
        </button>
        {state.data && onSave && (
          <button className="btn" disabled={!dirty || running} onClick={onSave}>{dirty ? 'Save edits' : 'Saved'}</button>
        )}
        {state.data && onApprove && (
          <button className="btn success" disabled={running} onClick={onApprove}>{approveLabel || 'Approve & continue →'}</button>
        )}
        {extra}
        <span className="grow" />
        {state.approved && !state.stale && <span className="badge ok">Approved</span>}
        {state.edited && <span className="badge">Edited by you</span>}
        {state.updatedAt && <span className="muted small">Updated {new Date(state.updatedAt).toLocaleTimeString()}</span>}
      </div>
      {running && <div className="progress-msg"><Spinner /> {state.message || 'Working…'}</div>}
      {state.status === 'error' && <div className="alert error">{state.error}</div>}
      {state.stale && state.data && !running && (
        <div className="alert warn">Earlier inputs changed after this phase ran. Re-run it, or keep it if the change does not matter here.</div>
      )}
    </div>
  );
}

const isHex = (v) => typeof v === 'string' && /^#([0-9a-f]{6}|[0-9a-f]{3})$/i.test(v);
const human = (k) => k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());

/**
 * Generic editor for model JSON: strings → textareas, string arrays → one-per-line,
 * object arrays → editable rows, hex colours → colour pickers. Keys starting with "_" are hidden.
 */
export function JsonEditor({ value, onChange, depth = 0 }) {
  if (value == null) return null;
  if (typeof value !== 'object') return null;
  return (
    <div className={depth ? 'json-nested' : 'json-root'}>
      {Object.entries(value).filter(([k]) => !k.startsWith('_')).map(([k, v]) => {
        const set = (nv) => onChange({ ...value, [k]: nv });
        if (isHex(v)) {
          return (
            <Field key={k} label={human(k)}>
              <div className="row gap"><input type="color" value={v.length === 4 ? `#${[...v.slice(1)].map((c) => c + c).join('')}` : v} onChange={(e) => set(e.target.value)} /><input value={v} onChange={(e) => set(e.target.value)} className="mono short" /></div>
            </Field>
          );
        }
        if (typeof v === 'string' || typeof v === 'number') return <Field key={k} label={human(k)} wide><Area value={String(v)} onChange={(s) => set(typeof v === 'number' ? Number(s) : s)} /></Field>;
        if (typeof v === 'boolean') return <Field key={k} label={human(k)}><input type="checkbox" checked={v} onChange={(e) => set(e.target.checked)} /></Field>;
        if (Array.isArray(v) && v.every((x) => typeof x === 'string')) {
          return <Field key={k} label={human(k)} hint="One per line" wide><Area value={lines(v)} onChange={(s) => set(unlines(s))} /></Field>;
        }
        if (Array.isArray(v)) {
          const keys = [...new Set(v.flatMap((x) => (x && typeof x === 'object' ? Object.keys(x) : [])))];
          return (
            <div key={k} className="field wide">
              <span className="label">{human(k)}</span>
              <div className="rows">
                {v.map((row, i) => (
                  <div className="row gap item-row" key={i}>
                    {keys.map((rk) => (
                      <Area key={rk} placeholder={rk} value={row?.[rk] ?? ''} onChange={(s) => { const n = [...v]; n[i] = { ...row, [rk]: s }; set(n); }} />
                    ))}
                    <button className="btn ghost sm" title="Remove" onClick={() => set(v.filter((_, j) => j !== i))}>✕</button>
                  </div>
                ))}
                <button className="btn ghost sm" onClick={() => set([...v, Object.fromEntries(keys.map((x) => [x, '']))])}>+ Add</button>
              </div>
            </div>
          );
        }
        return (
          <fieldset key={k} className="group">
            <legend>{human(k)}</legend>
            <JsonEditor value={v} onChange={set} depth={depth + 1} />
          </fieldset>
        );
      })}
    </div>
  );
}

export function useDraft(source) {
  const [draft, setDraft] = useState(() => clone(source));
  const [dirty, setDirty] = useState(false);
  const srcKey = JSON.stringify(source);
  const last = useRef(srcKey);
  useEffect(() => {
    if (srcKey !== last.current) { last.current = srcKey; setDraft(clone(source)); setDirty(false); }
  }, [srcKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return [draft, (d) => { setDraft(d); setDirty(true); }, dirty, () => setDirty(false)];
}
