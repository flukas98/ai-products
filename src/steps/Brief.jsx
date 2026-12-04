import { useEffect, useRef, useState } from 'react';
import { api, fileUrl } from '../api.js';
import { Area, Field, lines, unlines, Spinner } from '../ui.jsx';

const FORMAT_OPTS = [
  ['auto', 'Let AI choose'],
  ['image', 'Single image (4:5)'],
  ['carousel', 'Carousel / set of images'],
  ['story', 'Story sequence (9:16)'],
  ['reel', 'Reel / short video ≤ 60 s'],
];
const rid = () => Math.random().toString(36).slice(2, 8);

export default function Brief({ project, setProject, providers, goNext }) {
  const [brief, setBrief] = useState(project.brief);
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const timer = useRef();
  const pending = useRef(null);

  useEffect(() => () => flush(), []); // save on unmount (tab switch)

  async function flush() {
    clearTimeout(timer.current);
    if (!pending.current) return;
    const b = pending.current;
    pending.current = null;
    setSaving(true);
    try { setProject(await api.patch(project.id, { brief: b })); } catch (e) { setError(e.message); }
    setSaving(false);
  }
  const update = (patch) => {
    const b = { ...brief, ...patch };
    setBrief(b);
    pending.current = b;
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 700);
  };
  const setSetting = async (patch) => {
    try { setProject(await api.patch(project.id, { settings: patch })); } catch (e) { setError(e.message); }
  };

  async function upload(files, role, productId) {
    setError('');
    await flush();
    let p = project;
    for (const f of files) {
      setBusy(`Uploading ${f.name}…`);
      try { p = await api.upload(project.id, f, role, productId); } catch (e) { setError(`${f.name}: ${e.message}`); }
    }
    setBusy('');
    setProject(p);
    setBrief(p.brief);
  }
  async function removeAsset(assetId) {
    await flush();
    const p = await api.removeAsset(project.id, assetId);
    setProject(p);
    setBrief(p.brief);
  }

  const assets = (role) => project.assets.filter((a) => a.role === role);
  const setProduct = (i, patch) => update({ products: brief.products.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const formats = Array.from({ length: brief.postCount }, (_, i) => brief.formats?.[i] || 'auto');
  const s = project.settings;
  const missing = [!brief.brandName && 'brand name', !brief.website && !brief.instagram && 'website or Instagram', !brief.audience && 'target audience', !brief.goals && 'goal'].filter(Boolean);
  const llm = providers?.llm.find((x) => x.id === s.llm);

  return (
    <div className="stack">
      {error && <div className="alert error">{error}</div>}

      <section className="card">
        <h2>Brand</h2>
        <div className="form-grid">
          <Field label="Brand name *"><input value={brief.brandName} onChange={(e) => update({ brandName: e.target.value })} placeholder="e.g. GymBeam Hrvatska" /></Field>
          <Field label="Instagram profile"><input value={brief.instagram} onChange={(e) => update({ instagram: e.target.value })} placeholder="@handle or URL" /></Field>
          <Field label="Website / webshop"><input value={brief.website} onChange={(e) => update({ website: e.target.value })} placeholder="https://…" /></Field>
          <Field label="Reference & inspiration links" hint="One URL per line: catalogue, competitor posts, articles…" wide>
            <Area value={lines(brief.referenceLinks)} onChange={(v) => update({ referenceLinks: unlines(v) })} placeholder="https://…" />
          </Field>
        </div>
      </section>

      <section className="card">
        <h2>Images</h2>
        <p className="muted small">The logo and product photos are placed into the final posts exactly as uploaded (transparent PNGs look best). Instagram screenshots teach the AI the brand's visual style, since Instagram cannot be read automatically.</p>
        <div className="upload-grid">
          <Uploader title="Logo" role="logo" items={assets('logo')} project={project} onFiles={(f) => upload(f.slice(0, 1), 'logo')} onRemove={removeAsset} />
          <Uploader title="Instagram screenshots" role="instagram" multiple items={assets('instagram')} project={project} onFiles={(f) => upload(f, 'instagram')} onRemove={removeAsset} />
          <Uploader title="Inspiration / references" role="inspiration" multiple items={assets('inspiration')} project={project} onFiles={(f) => upload(f, 'inspiration')} onRemove={removeAsset} />
        </div>
        {busy && <p className="muted small"><Spinner /> {busy}</p>}
      </section>

      <section className="card">
        <div className="row between">
          <h2>Products to promote</h2>
          <button className="btn sm" onClick={() => update({ products: [...brief.products, { id: rid(), name: '', description: '', url: '', imageIds: [] }] })}>+ Add product</button>
        </div>
        {brief.products.length === 0 && <p className="muted">Add at least one product with a photo so it can appear in the posts.</p>}
        {brief.products.map((prod, i) => (
          <div key={prod.id} className="product-row">
            <div className="form-grid">
              <Field label="Name"><input value={prod.name} onChange={(e) => setProduct(i, { name: e.target.value })} /></Field>
              <Field label="Product page URL"><input value={prod.url} onChange={(e) => setProduct(i, { url: e.target.value })} placeholder="Facts are read from here" /></Field>
              <Field label="What to say about it" hint="Only real facts: the AI must not invent properties or prices." wide><Area value={prod.description} onChange={(v) => setProduct(i, { description: v })} /></Field>
            </div>
            <div className="row gap wrap">
              <Uploader title="Product photo" role="product" multiple compact items={project.assets.filter((a) => (prod.imageIds || []).includes(a.id))} project={project} onFiles={(f) => upload(f, 'product', prod.id)} onRemove={removeAsset} />
              <span className="grow" />
              <button className="btn ghost sm danger" onClick={() => update({ products: brief.products.filter((_, j) => j !== i) })}>Remove product</button>
            </div>
          </div>
        ))}
      </section>

      <section className="card">
        <h2>Audience & goals</h2>
        <div className="form-grid">
          <Field label="Target audience *" wide><Area value={brief.audience} onChange={(v) => update({ audience: v })} placeholder="Who should this reach? Age, interests, location, level…" /></Field>
          <Field label="End goal of the content *" wide><Area value={brief.goals} onChange={(v) => update({ goals: v })} placeholder="e.g. more saves and comments, launch a product, drive webshop visits" /></Field>
          <Field label="Tone / do's and don'ts" wide><Area value={brief.tone} onChange={(v) => update({ tone: v })} placeholder="Optional: the AI also infers this from the brand" /></Field>
          <Field label="Other notes" wide><Area value={brief.notes} onChange={(v) => update({ notes: v })} /></Field>
        </div>
      </section>

      <section className="card">
        <h2>Output</h2>
        <div className="form-grid">
          <Field label="Number of posts">
            <select value={brief.postCount} onChange={(e) => update({ postCount: Number(e.target.value) })}>
              {[1, 2, 3, 4, 5, 6].map((n) => <option key={n}>{n}</option>)}
            </select>
          </Field>
          <Field label="Reel length (seconds)" hint="Max 60">
            <input type="number" min={5} max={60} value={brief.reelSeconds} onChange={(e) => update({ reelSeconds: Number(e.target.value) })} />
          </Field>
          <Field label="Caption language">
            <select value={s.language} onChange={(e) => setSetting({ language: e.target.value })}>
              <option value="hr">Croatian</option><option value="en">English</option>
            </select>
          </Field>
        </div>
        <div className="format-picks">
          {formats.map((f, i) => (
            <Field key={i} label={`Post ${i + 1} format`}>
              <select value={f} onChange={(e) => { const n = [...formats]; n[i] = e.target.value; update({ formats: n }); }}>
                {FORMAT_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </Field>
          ))}
        </div>
      </section>

      <section className="card">
        <h2>AI providers</h2>
        {providers ? (
          <div className="form-grid">
            <ProviderSelect label="Text & vision model" list={providers.llm} value={s.llm} onChange={(v) => setSetting({ llm: v })} />
            <ProviderSelect label="Image generation" list={providers.image} value={s.image} onChange={(v) => setSetting({ image: v })} />
            <ProviderSelect label="Reel video" list={providers.video} value={s.video} onChange={(v) => setSetting({ video: v })} />
            <Field label="Product in image" hint="Overlay keeps the real packaging 100% exact.">
              <select value={s.productPlacement} onChange={(e) => setSetting({ productPlacement: e.target.value })}>
                <option value="overlay">Overlay real product photo (exact)</option>
                <option value="ai" disabled={s.image !== 'gemini'}>AI draws it from the reference (Gemini image)</option>
                <option value="none">No product</option>
              </select>
            </Field>
            <Field label="Seed" hint="Same seed + same inputs ⇒ similar images">
              <div className="row gap"><input type="number" value={s.seed} onChange={(e) => setSetting({ seed: Number(e.target.value) })} /><button className="btn ghost sm" onClick={() => setSetting({ seed: Math.floor(Math.random() * 1e6) })}>🎲</button></div>
            </Field>
          </div>
        ) : <Spinner />}
        {llm && !llm.ready && <div className="alert warn">{llm.label} is not configured: {llm.hint}</div>}
      </section>

      <div className="row gap sticky-actions">
        {missing.length > 0 && <span className="muted small">Missing: {missing.join(', ')}</span>}
        <span className="grow" />
        {saving && <span className="muted small">Saving…</span>}
        <button className="btn primary" disabled={!brief.brandName} onClick={async () => { await flush(); goNext(); }}>Save brief & analyse brand →</button>
      </div>
    </div>
  );
}

function ProviderSelect({ label, list, value, onChange }) {
  const cur = list.find((x) => x.id === value);
  return (
    <Field label={label} hint={cur?.hint}>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {list.map((p) => <option key={p.id} value={p.id}>{p.label} — {p.free ? 'free' : 'paid'}{p.ready ? '' : ' (not configured)'}</option>)}
      </select>
    </Field>
  );
}

function Uploader({ title, items, project, onFiles, onRemove, multiple, compact }) {
  const ref = useRef();
  const [over, setOver] = useState(false);
  const pick = (list) => { const f = [...list].filter((x) => x.type.startsWith('image/')); if (f.length) onFiles(f); };
  return (
    <div className={`uploader ${over ? 'over' : ''} ${compact ? 'compact' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files); }}>
      <div className="row between"><b className="small">{title}</b><button className="btn ghost sm" onClick={() => ref.current.click()}>+ Add</button></div>
      <input ref={ref} type="file" accept="image/*" multiple={multiple} hidden onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
      <div className="thumbs">
        {items.map((a) => (
          <div key={a.id} className="thumb" title={a.name}>
            <img src={fileUrl(project.id, `inputs/${a.file}`)} alt={a.name} />
            <button className="x" onClick={() => onRemove(a.id)} aria-label="Remove">✕</button>
          </div>
        ))}
        {!items.length && <span className="muted small">Drop images here</span>}
      </div>
    </div>
  );
}
