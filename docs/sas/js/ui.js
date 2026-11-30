// Composants d'interface partagés (repris de l'app micro-entreprise).
import { html, useState, useEffect, useRef } from '../../vendor/preact-htm.mjs';
import { readDocument, pdfPages } from '../../js/extract.js';
import { eur, frDate } from './engine.js';
const F = { parseAmount: (s) => { if (s == null) return null; const c = String(s).replace(/[€\s\u00A0\u202F]/g, '').replace(',', '.'); if (!c) return null; const v = Number(c); return Number.isFinite(v) ? v : null; } };
let toastTimer;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
}

const Line = ({ k, v, strong, cls = '' }) => html`
  <div class="line ${strong ? 'strong' : ''}"><span class="k">${k}</span><span class="v ${cls}">${eur(v)}</span></div>`;

const Card = ({ title, ico, children }) => html`
  <div class="card"><div class="card-title"><span class="ico">${ico}</span>${title}</div>${children}</div>`;

const Stat = ({ label, value, cls = '' }) => html`
  <div class="stat"><div class="label">${label}</div><div class="value ${cls}">${eur(value)}</div></div>`;

function Sheet({ title, onCancel, onDone, doneLabel = 'Enregistrer', doneDisabled, cancelLabel = 'Annuler', children }) {
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, []);
  return html`
    <div class="sheet-backdrop" onClick=${onCancel}></div>
    <div class="sheet" role="dialog">
      <div class="sheet-head">
        <button onClick=${onCancel} style="text-align:left">${cancelLabel}</button>
        <div class="title">${title}</div>
        ${onDone ? html`<button class="primary" disabled=${doneDisabled} onClick=${onDone}>${doneLabel}</button>` : html`<span style="min-width:80px"></span>`}
      </div>
      <div class="sheet-body">${children}</div>
    </div>`;
}

const Section = ({ label, help, children }) => html`
  <div class="form-section">
    ${label && html`<div class="label">${label}</div>`}
    <div class="fields">${children}</div>
    ${help && html`<div class="help">${help}</div>`}
  </div>`;

const TextField = ({ label, value, onInput, placeholder, left, type = 'text', inputmode, autocap }) => html`
  <label class="field">
    ${label && html`<span>${label}</span>`}
    <input class=${left || !label ? 'left' : ''} type=${type} inputmode=${inputmode} placeholder=${placeholder}
      autocapitalize=${autocap || 'sentences'} value=${value} onInput=${(e) => onInput(e.target.value)} />
  </label>`;

const AmountInput = ({ label, value, onInput }) => html`
  <label class="field">
    <span>${label}</span>
    <input type="text" inputmode="decimal" placeholder="0,00" class="num" value=${value} onInput=${(e) => onInput(e.target.value)} />
    <span class="suffix">€</span>
  </label>`;

const DateField = ({ label, value, onInput }) => html`
  <label class="field"><span>${label}</span><input type="date" value=${value} onInput=${(e) => e.target.value && onInput(e.target.value)} /></label>`;

const SelectField = ({ label, value, onChange, options }) => html`
  <label class="field">
    <span>${label}</span>
    <select value=${value} onChange=${(e) => onChange(e.target.value)}>
      ${Object.entries(options).map(([k, v]) => html`<option value=${k}>${v}</option>`)}
    </select>
  </label>`;

const Toggle = ({ label, checked, onChange }) => html`
  <label class="field toggle">
    <span>${label}</span>
    <span class="switch"><input type="checkbox" checked=${checked} onChange=${(e) => onChange(e.target.checked)} /><span></span></span>
  </label>`;

const Chips = ({ items, onPick }) => items.length ? html`
  <div class="chips">${items.map((it) => html`<button type="button" class="chip" onClick=${() => onPick(it)}>${it}</button>`)}</div>` : null;

function NumberField({ label, value, onChange, suffix, decimals = 2 }) {
  const [text, setText] = useState(String(value).replace('.', ','));
  useEffect(() => { if (F.parseAmount(text) !== value) setText(String(value).replace('.', ',')); }, [value]);
  return html`
    <label class="field">
      <span>${label}</span>
      <input type="text" inputmode=${decimals ? 'decimal' : 'numeric'} class="num" value=${text}
        onInput=${(e) => { setText(e.target.value); const v = F.parseAmount(e.target.value); if (v != null) onChange(v); }} />
      <span class="suffix">${suffix}</span>
    </label>`;
}

function Overlay({ text, progress }) {
  return html`<div class="overlay"><div class="box"><div class="spinner"></div>
    <div>${text}</div>${progress != null && html`<div class="tiny muted" style="margin-top:4px">${Math.round(progress * 100)} %</div>`}</div></div>`;
}

function suggestionsFrom(values, query) {
  const seen = new Set(), list = [];
  for (const v of values) { const k = v.toLowerCase(); if (v && !seen.has(k)) { seen.add(k); list.push(v); } }
  const q = query.trim().toLowerCase();
  if (!q) return list.slice(0, 8);
  if (list.some((x) => x.toLowerCase() === q)) return [];
  return list.filter((x) => x.toLowerCase().includes(q)).slice(0, 8);
}

/** Bouton invisible de sélection de fichier (PDF, photo, appareil photo). */
function useFilePicker(onFile, accept = 'application/pdf,image/*') {
  const ref = useRef();
  const input = html`<input ref=${ref} type="file" accept=${accept} class="hidden"
    onChange=${(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f); }} />`;
  return [input, () => ref.current?.click()];
}

// ======================================================================
// Visualisation d'un justificatif
// ======================================================================

function AttachmentViewer({ id, api, onClose }) {
  const box = useRef();
  const [error, setError] = useState(null);
  useEffect(() => {
    let url;
    (async () => {
      const att = await api.getAttachment(id);
      if (!att) { setError('Document introuvable.'); return; }
      if (att.type === 'application/pdf') {
        const pages = await pdfPages(att.data);
        pages.forEach((c) => box.current?.appendChild(c));
      } else {
        url = URL.createObjectURL(new Blob([att.data], { type: att.type }));
        const img = new Image(); img.src = url; box.current?.appendChild(img);
      }
    })().catch((e) => setError(String(e?.message || e)));
    return () => url && URL.revokeObjectURL(url);
  }, [id]);
  return html`<${Sheet} title="Justificatif" cancelLabel="Fermer" onCancel=${onClose}>
    ${error && html`<p class="muted">${error}</p>`}
    <div class="viewer" ref=${box}></div>
  <//>`;
}

// ======================================================================
// Pièce jointe dans un formulaire
// ======================================================================

function AttachmentSection({ attachment, setAttachment, api, kind, onExtracted, created }) {
  const [busy, setBusy] = useState(null);
  const [viewing, setViewing] = useState(false);
  const [input, pick] = useFilePicker(async (file) => {
    setBusy(0);
    try {
      const { attachment: att, info } = await readDocument(file, kind, (p) => setBusy(p));
      const id = await api.addAttachment(att);
      created.current.push(id);
      setAttachment({ id, type: att.type });
      onExtracted?.(info);
    } catch (e) { toast('Import impossible : ' + (e?.message || e)); }
    setBusy(null);
  });
  return html`
    <${Section} label="Justificatif">
      ${attachment ? html`
        <button type="button" class="field link" style="width:100%" onClick=${() => setViewing(true)}>📄 Voir le document</button>
        <button type="button" class="field link red" style="width:100%;color:var(--red)" onClick=${() => setAttachment(null)}>Détacher le document</button>`
      : html`<button type="button" class="field link" style="width:100%" onClick=${pick}>📎 Joindre un PDF ou une photo</button>`}
    <//>
    ${input}
    ${busy != null && html`<${Overlay} text="Lecture du document…" progress=${busy || null} />`}
    ${viewing && html`<${AttachmentViewer} id=${attachment.id} api=${api} onClose=${() => setViewing(false)} />`}`;
}

/** Nettoyage des fichiers importés pendant l'édition mais non conservés. */
function useAttachmentCleanup(api, initialCreated) {
  const created = useRef(initialCreated);
  const finish = (keepId, previousId) => {
    for (const id of created.current) if (id !== keepId) api.delAttachment(id);
    if (previousId && previousId !== keepId && !created.current.includes(previousId)) api.delAttachment(previousId);
  };
  const cancel = (originalId) => { for (const id of created.current) if (id !== originalId) api.delAttachment(id); };
  return { created, finish, cancel };
}


function BarChart({ data, labels = ['CA encaissé', 'Achats'] }) {
  const W = 340, H = 150, pad = 18;
  const max = Math.max(1, ...data.flatMap((d) => [d.ca, d.achats]));
  const bw = (W - pad) / data.length;
  const fmt = (v) => v >= 1000 ? `${Math.round(v / 1000)} k` : `${Math.round(v)}`;
  return html`<svg class="chart" viewBox="0 0 ${W} ${H + 18}" preserveAspectRatio="none">
    ${[0.5, 1].map((r) => html`<line x1=${pad} x2=${W} y1=${H - (H - 10) * r} y2=${H - (H - 10) * r} stroke="var(--line)" stroke-width="0.5" />
      <text x="0" y=${H - (H - 10) * r + 3} font-size="8" fill="var(--muted)">${fmt(max * r)}</text>`)}
    ${data.map((d, i) => {
      const x = pad + i * bw, h1 = (H - 10) * d.ca / max, h2 = (H - 10) * d.achats / max, w = bw * 0.34;
      return html`<g>
        <rect x=${x + bw * 0.14} y=${H - h1} width=${w} height=${h1} rx="2" fill="var(--green)" />
        <rect x=${x + bw * 0.14 + w + 1} y=${H - h2} width=${w} height=${h2} rx="2" fill="var(--red)" opacity="0.7" />
        <text x=${x + bw / 2} y=${H + 13} font-size="8.5" text-anchor="middle" fill="var(--muted)">${d.label}</text></g>`;
    })}
  </svg>
  <div class="legend"><span><i style="background:var(--green)"></i>${labels[0]}</span><span><i style="background:var(--red);opacity:.7"></i>${labels[1]}</span></div>`;
}

function Threshold({ title, value, limit }) {
  const r = limit > 0 ? value / limit : 0;
  const color = r >= 1 ? 'var(--red)' : r >= 0.8 ? 'var(--orange)' : 'var(--green)';
  return html`<div>
    <div class="row small"><span>${title}</span><span class="spacer"></span><span class="muted num">${eur(value)} / ${eur(limit)}</span></div>
    <div class="bar"><div style="width:${Math.min(100, r * 100)}%;background:${color}"></div></div>
  </div>`;
}

const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => window.navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

export { toast, Line, Card, Stat, Sheet, Section, TextField, AmountInput, DateField, SelectField, Toggle, Chips, NumberField, Overlay, suggestionsFrom, useFilePicker, AttachmentViewer, AttachmentSection, useAttachmentCleanup, BarChart, Threshold, isIOS, isStandalone, frDate };
