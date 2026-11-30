import { html, render, useState, useEffect, useMemo, useRef } from '../../vendor/preact-htm.mjs';
import { createDB, requestPersistence } from '../../js/db.js';
import { readDocument } from '../../js/extract.js';
import * as E from './engine.js';
import { SALE_KINDS, PURCHASE_KINDS, OPERATIONS, METHODS, VAT_RATES } from './accounts.js';
import * as R from './reports.js';
import {
  toast, Line, Card, Stat, Sheet, Section, TextField, AmountInput, DateField, SelectField, Toggle, Chips, Overlay,
  suggestionsFrom, useFilePicker, AttachmentSection, useAttachmentCleanup, BarChart, isIOS, isStandalone,
} from './ui.js';

const { eur, frDate, round2 } = E;
const db = createDB('compta-sas', ['sales', 'purchases', 'operations', 'attachments']);
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const parseAmount = (s) => { if (s == null) return null; const c = String(s).replace(/[€\s  ]/g, '').replace(',', '.'); if (!c) return null; const v = Number(c); return Number.isFinite(v) ? v : null; };
const amountInput = (v) => v == null || v === '' ? '' : round2(v).toFixed(2).replace('.', ',').replace(/,00$/, '');
const byRecent = (list, key = 'date') => list.slice().sort((a, b) => (b[key] || '').localeCompare(a[key] || ''));
const VAT_LABEL = { franchise: 'Franchise en base (pas de TVA)', simplifie: 'Réel simplifié', normal: 'Réel normal' };

// Catégories devinées par la lecture des documents (app micro) → catégories SAS
const GUESS = { telecom: 'telecom', deplacement: 'travel', logiciel: 'software', formation: 'training', publicite: 'ads',
  banqueAssurance: 'insurance', materiel: 'smallEquip', fournitures: 'office', marchandises: 'stock' };

// ======================================================================
// Données
// ======================================================================

const upsert = (list, item) => { const i = list.findIndex((x) => x.id === item.id); if (i < 0) return [...list, item]; const c = list.slice(); c[i] = item; return c; };

function useStore() {
  const [state, setState] = useState({ loaded: false, sales: [], purchases: [], operations: [], settings: E.withDefaults() });
  const ref = useRef(state);
  ref.current = state;
  useEffect(() => {
    (async () => {
      const [sales, purchases, operations, settings] = await Promise.all([db.all('sales'), db.all('purchases'), db.all('operations'), db.getMeta('settings')]);
      setState({ loaded: true, sales: sales || [], purchases: purchases || [], operations: operations || [], settings: E.withDefaults(settings) });
      requestPersistence();
    })().catch((e) => setState((s) => ({ ...s, loaded: true, error: String(e?.message || e) })));
  }, []);

  const api = useMemo(() => {
    const saver = (store) => async (x) => { await db.put(store, x); setState((st) => ({ ...st, [store]: upsert(st[store], x) })); };
    const deleter = (store) => async (x) => {
      if (x.attachmentId) await db.del('attachments', x.attachmentId);
      await db.del(store, x.id);
      setState((st) => ({ ...st, [store]: st[store].filter((y) => y.id !== x.id) }));
    };
    return {
      saveSale: saver('sales'), deleteSale: deleter('sales'),
      savePurchase: saver('purchases'), deletePurchase: deleter('purchases'),
      saveOperation: saver('operations'), deleteOperation: deleter('operations'),
      async addAttachment(att) { const id = uid(); await db.put('attachments', { id, ...att }); return id; },
      delAttachment: (id) => id && db.del('attachments', id),
      getAttachment: (id) => db.get('attachments', id),
      updateSettings(patch) {
        const settings = { ...ref.current.settings, ...patch };
        db.setMeta('settings', settings);
        setState((st) => ({ ...st, settings }));
      },
      async restore(b) {
        const st = ref.current;
        const existing = new Set(await db.attachmentKeys());
        for (const a of b.attachments) if (!existing.has(a.id)) await db.put('attachments', a);
        const added = {};
        for (const store of ['sales', 'purchases', 'operations']) {
          const ids = new Set(st[store].map((x) => x.id));
          added[store] = b[store].filter((x) => !ids.has(x.id));
          for (const x of added[store]) await db.put(store, x);
        }
        let settings = st.settings;
        if (!E.isConfigured(settings)) { settings = b.settings; await db.setMeta('settings', settings); }
        setState((cur) => ({ ...cur, settings, sales: [...cur.sales, ...added.sales], purchases: [...cur.purchases, ...added.purchases], operations: [...cur.operations, ...added.operations] }));
        return added;
      },
    };
  }, []);
  return [state, api];
}

// Données « stables » pour le moteur (mémorisation des calculs)
function useData(state) {
  return useMemo(() => ({ settings: state.settings, sales: state.sales, purchases: state.purchases, operations: state.operations }),
    [state.settings, state.sales, state.purchases, state.operations]);
}

const LockedBanner = () => html`<div class="banner warn">🔒 <span>Cette période est <b>clôturée</b> : la pièce ne peut plus être modifiée (obligation d'inaltérabilité). Si c'est une erreur, passez une écriture de correction à une date ouverte.</span></div>`;

// ======================================================================
// Assistant de démarrage
// ======================================================================

function Setup({ state, api }) {
  const s = state.settings;
  const y = new Date().getFullYear();
  const [f, setF] = useState({
    companyName: s.companyName, legalForm: s.legalForm || 'SAS', siren: s.siren, president: s.president,
    firstStart: s.firstStart || E.today(), firstEnd: s.firstEnd || `${y}-12-31`, vatRegime: s.vatRegime || 'franchise',
    associates: s.associates.length ? s.associates.map((a) => a.name).join(', ') : '',
  });
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const [restoreInput, pickRestore] = useFilePicker(async (file) => {
    try { const b = R.readBackup(await file.arrayBuffer()); await api.restore(b); toast('Sauvegarde restaurée'); } catch (e) { toast(e?.message || String(e)); }
  }, '.zip,application/zip');
  const valid = f.companyName.trim() && f.firstStart && f.firstEnd && f.firstEnd > f.firstStart;
  const go = () => {
    const associates = f.associates.split(/[,;\n]/).map((n) => n.trim()).filter(Boolean).map((name, i) => ({ id: s.associates[i]?.id || uid(), name }));
    api.updateSettings({ ...f, associates });
  };
  const choice = (k, title, text) => html`
    <button type="button" class="item" style="align-items:flex-start" onClick=${() => set({ vatRegime: k })}>
      <div class="emoji">${f.vatRegime === k ? '🔘' : '⚪️'}</div>
      <div class="main"><div class="t1">${title}</div><div class="small muted" style="white-space:normal">${text}</div></div>
    </button>`;
  return html`<div class="screen">
    <div class="header"><h1>Compta SAS</h1></div>
    <p class="muted">Quelques informations pour démarrer. Tout reste modifiable ensuite dans <b>Plus → Réglages</b>.</p>
    <${Section} label="La société">
      <${TextField} label="Nom" value=${f.companyName} onInput=${(v) => set({ companyName: v })} />
      <${SelectField} label="Forme" value=${f.legalForm} onChange=${(v) => set({ legalForm: v })} options=${{ SAS: 'SAS', SASU: 'SASU (associé unique)' }} />
      <${TextField} label="SIREN" value=${f.siren} inputmode="numeric" placeholder="Après immatriculation" onInput=${(v) => set({ siren: v })} />
      <${TextField} label="Président(e)" value=${f.president} autocap="words" onInput=${(v) => set({ president: v })} />
    <//>
    <${Section} label="Premier exercice comptable" help="Début : date de création (immatriculation). Fin : celle prévue dans vos statuts, souvent le 31 décembre. Le premier exercice peut durer jusqu'au 31 décembre de l'année suivante.">
      <${DateField} label="Début" value=${f.firstStart} onInput=${(v) => set({ firstStart: v })} />
      <${DateField} label="Fin" value=${f.firstEnd} onInput=${(v) => set({ firstEnd: v })} />
    <//>
    <div class="form-section"><div class="label">TVA</div>
      <div class="list">
        ${choice('franchise', 'Franchise en base', 'Vous ne facturez pas de TVA et ne la récupérez pas. Possible tant que le CA reste sous 85 000 € (ventes) ou 37 500 € (services).')}
        ${choice('simplifie', 'Réel simplifié', 'Vous facturez la TVA ; une déclaration par an (CA12) et deux acomptes (juillet, décembre).')}
        ${choice('normal', 'Réel normal', 'Vous facturez la TVA ; une déclaration chaque mois (CA3).')}
      </div>
      <div class="help">Indiqué dans votre dossier d'immatriculation. Dans le doute, demandez au service des impôts des entreprises (SIE).</div>
    </div>
    <${Section} label="Associés" help="Séparez les noms par des virgules. Sert à suivre l'argent avancé par chacun (comptes courants) et les notes de frais.">
      <${TextField} value=${f.associates} placeholder="Ex : Clément, Alex" onInput=${(v) => set({ associates: v })} />
    <//>
    <button class="btn block" disabled=${!valid} onClick=${go}>Commencer</button>
    <p class="note" style="text-align:center"><button class="link" onClick=${pickRestore}>J'ai déjà une sauvegarde Compta SAS</button></p>
    ${restoreInput}
  </div>`;
}

// ======================================================================
// Formulaire de vente
// ======================================================================

function nextInvoiceNumber(sales) {
  const last = byRecent(sales, 'createdAt').map((s) => s.invoiceNumber).find(Boolean);
  if (!last) return `F${new Date().getFullYear()}-001`;
  const m = last.match(/^(.*?)(\d+)$/);
  if (!m) return '';
  return m[1] + String(Number(m[2]) + 1).padStart(m[2].length, '0');
}

function computeSale(amount, mode, rate, franchise) {
  if (amount == null) return { ht: 0, vat: 0, ttc: 0 };
  if (franchise) return { ht: round2(amount), vat: 0, ttc: round2(amount) };
  if (mode === 'ht') { const ht = round2(amount), vat = round2(ht * rate / 100); return { ht, vat, ttc: round2(ht + vat) }; }
  const ttc = round2(amount), ht = round2(ttc / (1 + rate / 100)); return { ht, vat: round2(ttc - ht), ttc };
}

function SaleForm({ entry, draft, state, api, onClose }) {
  const { sales, settings: s } = state;
  const franchise = s.vatRegime === 'franchise';
  const d = draft || {};
  const recent = byRecent(sales);
  const [f, setF] = useState(() => entry ? {
    client: entry.client, label: entry.label, kind: entry.kind, amount: amountInput(franchise ? entry.ttc : entry.ht), mode: 'ht',
    rate: entry.vatRate ?? 20, date: entry.date, invoiceNumber: entry.invoiceNumber, paid: !!entry.paymentDate,
    paymentDate: entry.paymentDate || E.today(), method: entry.method || 'virement', notes: entry.notes || '',
  } : {
    client: d.party || '', label: d.label || '', kind: recent[0]?.kind || 'goods',
    amount: d.amount != null ? amountInput(d.amount) : '', mode: d.amount != null ? 'ttc' : 'ht', rate: recent[0]?.vatRate ?? 20,
    date: d.date || E.today(), invoiceNumber: d.invoiceNumber || (d.fromDocument ? '' : nextInvoiceNumber(sales)),
    paid: !d.fromDocument, paymentDate: E.today(), method: recent[0]?.method || 'virement', notes: '',
  });
  const [attachment, setAttachment] = useState(() => { const id = entry?.attachmentId || d.attachmentId; return id ? { id, type: entry?.attachmentType || d.attachmentType } : null; });
  const cleanup = useAttachmentCleanup(api, d.attachmentId ? [d.attachmentId] : []);
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const amt = computeSale(parseAmount(f.amount), f.mode, Number(f.rate), franchise);
  const lockedInvoice = entry && E.isLocked(s, entry.date);
  const lockedPayment = entry?.paymentDate && E.isLocked(s, entry.paymentDate);
  const newInLocked = !entry && E.isLocked(s, f.date);
  const canSave = amt.ttc > 0 && f.client.trim() && !newInLocked && !(f.paid && E.isLocked(s, f.paymentDate) && !lockedPayment);

  const clientSugg = suggestionsFrom(recent.map((x) => x.client), f.client);
  const labelSugg = [...new Set(recent.filter((x) => !f.client || x.client.toLowerCase() === f.client.toLowerCase()).map((x) => x.label).filter(Boolean))].filter((l) => l !== f.label).slice(0, 6);
  const pickClient = (name) => {
    const last = recent.find((x) => x.client === name && x.id !== entry?.id);
    set({ client: name, ...(last ? { label: f.label || last.label, kind: last.kind, rate: last.vatRate ?? f.rate, method: last.method || f.method } : {}) });
  };
  const onExtracted = (info) => set({ client: f.client || info.party || '', invoiceNumber: f.invoiceNumber || info.invoiceNumber || '',
    ...(f.amount ? {} : info.amount != null ? { amount: amountInput(info.amount), mode: 'ttc' } : {}), date: info.date && !entry ? info.date : f.date });

  const save = async () => {
    const now = new Date().toISOString();
    const x = lockedInvoice ? { ...entry } : {
      ...(entry || {}), id: entry?.id || uid(), createdAt: entry?.createdAt || now,
      client: f.client.trim(), label: f.label.trim(), kind: f.kind, date: f.date, invoiceNumber: f.invoiceNumber.trim(),
      ht: amt.ht, vat: amt.vat, ttc: amt.ttc, vatRate: franchise ? 0 : Number(f.rate), notes: f.notes,
      attachmentId: attachment?.id || null, attachmentType: attachment?.type || null,
    };
    if (!lockedPayment) { x.paymentDate = f.paid ? f.paymentDate : null; x.method = f.method; }
    x.updatedAt = now;
    await api.saveSale(x);
    cleanup.finish(x.attachmentId, entry?.attachmentId);
    onClose();
  };
  const cancel = () => { cleanup.cancel(entry?.attachmentId); onClose(); };

  return html`<${Sheet} title=${entry ? 'Facture client' : 'Nouvelle vente'} onCancel=${cancel} onDone=${save} doneDisabled=${!canSave}>
    ${lockedInvoice && html`<${LockedBanner} />`}
    ${newInLocked && html`<div class="banner warn">🔒 <span>La date choisie est dans une période clôturée.</span></div>`}
    ${d.fromDocument && html`<div class="banner">✨ <span>Pré-rempli depuis le document : vérifiez les valeurs.</span></div>`}
    <fieldset disabled=${lockedInvoice}>
      <${Section} label="Client">
        <${TextField} value=${f.client} placeholder="Nom du client" autocap="words" onInput=${(v) => set({ client: v })} />
        <${Chips} items=${lockedInvoice ? [] : clientSugg} onPick=${pickClient} />
      <//>
      <${Section} label="Ce que vous vendez">
        <${TextField} value=${f.label} placeholder="Ex : Display DZ-BT12, prestation…" onInput=${(v) => set({ label: v })} />
        <${Chips} items=${lockedInvoice ? [] : labelSugg} onPick=${(v) => set({ label: v })} />
        <${SelectField} label="Type" value=${f.kind} onChange=${(v) => set({ kind: v })} options=${Object.fromEntries(Object.entries(SALE_KINDS).map(([k, v]) => [k, v.label]))} />
      <//>
      <${Section} label="Montant" help=${franchise ? 'Franchise en base : pas de TVA. La facture doit porter la mention « TVA non applicable, art. 293 B du CGI ».' : `HT ${eur(amt.ht)} + TVA ${eur(amt.vat)} = TTC ${eur(amt.ttc)}`}>
        ${!franchise && html`<div style="padding:8px 10px"><div class="segmented">
          ${[['ht', 'Je saisis le HT'], ['ttc', 'Je saisis le TTC']].map(([k, l]) => html`<button type="button" class=${f.mode === k ? 'on' : ''} onClick=${() => set({ mode: k })}>${l}</button>`)}
        </div></div>`}
        <${AmountInput} label=${franchise ? 'Montant' : f.mode === 'ht' ? 'Montant HT' : 'Montant TTC'} value=${f.amount} onInput=${(v) => set({ amount: v })} />
        ${!franchise && html`<${SelectField} label="Taux de TVA" value=${String(f.rate)} onChange=${(v) => set({ rate: Number(v) })}
          options=${Object.fromEntries(VAT_RATES.map((r) => [String(r), `${String(r).replace('.', ',')} %`]))} />`}
      <//>
      <${Section} label="Facture">
        <${TextField} label="N° de facture" value=${f.invoiceNumber} autocap="characters" onInput=${(v) => set({ invoiceNumber: v })} />
        <${DateField} label="Date de facture" value=${f.date} onInput=${(v) => set({ date: v })} />
      <//>
    </fieldset>
    <fieldset disabled=${lockedPayment}>
      <${Section} label="Paiement">
        <${Toggle} label="Paiement reçu" checked=${f.paid} onChange=${(v) => set({ paid: v })} />
        ${f.paid && html`<${DateField} label="Reçu le" value=${f.paymentDate} onInput=${(v) => set({ paymentDate: v })} />`}
        <${SelectField} label="Mode" value=${f.method} onChange=${(v) => set({ method: v })} options=${METHODS} />
      <//>
    </fieldset>
    <fieldset disabled=${lockedInvoice}>
      <${AttachmentSection} attachment=${attachment} setAttachment=${setAttachment} api=${api} kind="sale" onExtracted=${onExtracted} created=${cleanup.created} />
      <${Section} label="Notes"><${TextField} value=${f.notes} placeholder="Facultatif" onInput=${(v) => set({ notes: v })} /><//>
    </fieldset>
    ${entry && !lockedInvoice && html`<button class="btn danger block" onClick=${async () => { if (confirm('Supprimer cette vente ?')) { await api.deleteSale(entry); onClose(); } }}>Supprimer</button>`}
  <//>`;
}

// ======================================================================
// Formulaire d'achat
// ======================================================================

function PurchaseForm({ entry, draft, state, api, onClose }) {
  const { purchases, settings: s } = state;
  const franchise = s.vatRegime === 'franchise';
  const d = draft || {};
  const recent = byRecent(purchases);
  const [f, setF] = useState(() => {
    if (entry) return {
      supplier: entry.supplier, label: entry.label, kind: entry.kind, ttc: amountInput(entry.ttc), vat: entry.vat ? amountInput(entry.vat) : '',
      date: entry.date, invoiceNumber: entry.invoiceNumber, paid: !!entry.paymentDate, paymentDate: entry.paymentDate || E.today(),
      method: entry.method || 'carte', paidBy: entry.paidBy || 'company', years: entry.assetYears || '', notes: entry.notes || '',
    };
    const known = d.party && recent.find((p) => p.supplier.toLowerCase() === d.party.toLowerCase());
    return {
      supplier: known ? known.supplier : (d.party || ''), label: d.label || known?.label || '',
      kind: known?.kind || GUESS[d.purchaseCategory] || 'other',
      ttc: d.amount != null ? amountInput(d.amount) : '', vat: d.vat != null ? amountInput(d.vat) : '',
      date: d.date || E.today(), invoiceNumber: d.invoiceNumber || '', paid: true, paymentDate: d.date || E.today(),
      method: recent[0]?.method || 'carte', paidBy: 'company', years: '', notes: '',
    };
  });
  const [attachment, setAttachment] = useState(() => { const id = entry?.attachmentId || d.attachmentId; return id ? { id, type: entry?.attachmentType || d.attachmentType } : null; });
  const cleanup = useAttachmentCleanup(api, d.attachmentId ? [d.attachmentId] : []);
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const ttc = parseAmount(f.ttc) || 0;
  const vat = franchise ? 0 : (parseAmount(f.vat) || 0);
  const ht = round2(ttc - vat);
  const k = PURCHASE_KINDS[f.kind] || PURCHASE_KINDS.other;
  const lockedInvoice = entry && E.isLocked(s, entry.date);
  const lockedPayment = entry?.paymentDate && E.isLocked(s, entry.paymentDate);
  const newInLocked = !entry && E.isLocked(s, f.date);
  const canSave = ttc > 0 && f.supplier.trim() && vat < ttc && !newInLocked && !(f.paid && E.isLocked(s, f.paymentDate) && !lockedPayment);
  const sugg = suggestionsFrom(recent.map((p) => p.supplier), f.supplier);
  const pickSupplier = (name) => {
    const last = recent.find((p) => p.supplier === name && p.id !== entry?.id);
    set({ supplier: name, ...(last ? { label: f.label || last.label, kind: last.kind, method: last.method || f.method } : {}) });
  };
  const onExtracted = (info) => set({
    supplier: f.supplier || info.party || '', ttc: f.ttc || (info.amount != null ? amountInput(info.amount) : ''),
    vat: f.vat || (info.vat != null ? amountInput(info.vat) : ''), invoiceNumber: f.invoiceNumber || info.invoiceNumber || '',
    date: info.date && !entry ? info.date : f.date, kind: f.kind !== 'other' ? f.kind : (GUESS[info.purchaseCategory] || 'other'),
  });
  const setRate = (r) => set({ vat: r ? amountInput(round2(ttc - ttc / (1 + r / 100))) : '' });
  const assetTooSmall = !k.asset && ht >= 500 && ['smallEquip', 'office'].includes(f.kind);

  const save = async () => {
    const now = new Date().toISOString();
    const x = lockedInvoice ? { ...entry } : {
      ...(entry || {}), id: entry?.id || uid(), createdAt: entry?.createdAt || now,
      supplier: f.supplier.trim(), label: f.label.trim(), kind: f.kind, date: f.date, invoiceNumber: f.invoiceNumber.trim(),
      ttc: round2(ttc), vat: round2(vat), ht, assetYears: k.asset ? (Number(f.years) || k.years) : null, notes: f.notes,
      attachmentId: attachment?.id || null, attachmentType: attachment?.type || null,
    };
    if (!lockedPayment) { x.paymentDate = f.paid ? f.paymentDate : null; x.method = f.method; x.paidBy = f.paidBy; }
    x.updatedAt = now;
    await api.savePurchase(x);
    cleanup.finish(x.attachmentId, entry?.attachmentId);
    onClose();
  };
  const cancel = () => { cleanup.cancel(entry?.attachmentId); onClose(); };
  const payers = { company: 'La société (compte pro)', ...Object.fromEntries(s.associates.map((a) => [a.id, `${a.name} (argent perso)`])) };

  return html`<${Sheet} title=${entry ? 'Facture fournisseur' : 'Nouvel achat'} onCancel=${cancel} onDone=${save} doneDisabled=${!canSave}>
    ${lockedInvoice && html`<${LockedBanner} />`}
    ${newInLocked && html`<div class="banner warn">🔒 <span>La date choisie est dans une période clôturée.</span></div>`}
    ${d.fromDocument && html`<div class="banner">✨ <span>Pré-rempli depuis le document : vérifiez les valeurs.</span></div>`}
    <fieldset disabled=${lockedInvoice}>
      <${Section} label="Fournisseur">
        <${TextField} value=${f.supplier} placeholder="Nom du fournisseur" autocap="words" onInput=${(v) => set({ supplier: v })} />
        <${Chips} items=${lockedInvoice ? [] : sugg} onPick=${pickSupplier} />
      <//>
      <${Section} label="Achat" help=${k.asset ? `Matériel durable : il est « amorti », c'est-à-dire réparti comme charge sur ${Number(f.years) || k.years} ans. Le calcul est automatique.` : assetTooSmall ? '💡 À partir de 500 € HT, un matériel durable doit être classé dans une catégorie « 500 € HT et plus ».' : ''}>
        <${TextField} value=${f.label} placeholder="Ex : Cartons DZ-BT13, abonnement Shopify…" onInput=${(v) => set({ label: v })} />
        <${SelectField} label="Catégorie" value=${f.kind} onChange=${(v) => set({ kind: v })} options=${Object.fromEntries(Object.entries(PURCHASE_KINDS).map(([key, v]) => [key, v.label]))} />
        ${k.asset && html`<${TextField} label="Durée d'utilisation (ans)" value=${f.years} placeholder=${String(k.years)} inputmode="numeric" onInput=${(v) => set({ years: v })} />`}
        <${DateField} label="Date de la facture" value=${f.date} onInput=${(v) => set({ date: v })} />
        <${TextField} label="N° facture / ticket" value=${f.invoiceNumber} onInput=${(v) => set({ invoiceNumber: v })} />
      <//>
      <${Section} label="Montant" help=${franchise ? 'Franchise en base : la TVA payée n’est pas récupérable, seul le TTC compte.' : `HT ${eur(ht)} + TVA ${eur(vat)} = TTC ${eur(ttc)}. La TVA est récupérable si elle figure sur une vraie facture à votre nom.`}>
        <${AmountInput} label="Total TTC" value=${f.ttc} onInput=${(v) => set({ ttc: v })} />
        ${!franchise && html`<${AmountInput} label="Dont TVA" value=${f.vat} onInput=${(v) => set({ vat: v })} />
          <div class="chips" style="padding-top:2px">${[20, 10, 5.5, 0].map((r) => html`<button type="button" class="chip" onClick=${() => setRate(r)}>${r ? `TVA ${String(r).replace('.', ',')} %` : 'Sans TVA'}</button>`)}</div>`}
      <//>
    </fieldset>
    <fieldset disabled=${lockedPayment}>
      <${Section} label="Paiement" help=${f.paidBy !== 'company' ? 'Payé avec de l’argent personnel : la société doit cette somme à l’associé (note de frais). Enregistrez le remboursement dans Opérations.' : ''}>
        <${Toggle} label="Déjà payé" checked=${f.paid} onChange=${(v) => set({ paid: v })} />
        ${f.paid && html`
          <${DateField} label="Payé le" value=${f.paymentDate} onInput=${(v) => set({ paymentDate: v })} />
          ${s.associates.length > 0 && html`<${SelectField} label="Payé par" value=${f.paidBy} onChange=${(v) => set({ paidBy: v })} options=${payers} />`}
          ${f.paidBy === 'company' && html`<${SelectField} label="Mode" value=${f.method} onChange=${(v) => set({ method: v })} options=${METHODS} />`}`}
      <//>
    </fieldset>
    <fieldset disabled=${lockedInvoice}>
      <${AttachmentSection} attachment=${attachment} setAttachment=${setAttachment} api=${api} kind="purchase" onExtracted=${onExtracted} created=${cleanup.created} />
      <${Section} label="Notes"><${TextField} value=${f.notes} placeholder="Facultatif" onInput=${(v) => set({ notes: v })} /><//>
    </fieldset>
    ${entry && !lockedInvoice && html`<button class="btn danger block" onClick=${async () => { if (confirm('Supprimer cet achat ?')) { await api.deletePurchase(entry); onClose(); } }}>Supprimer</button>`}
  <//>`;
}

// ======================================================================
// Formulaire d'opération (banque, associés, impôts…)
// ======================================================================

function OperationForm({ entry, type, state, api, onClose }) {
  const s = state.settings;
  const t = entry?.type || type;
  const def = OPERATIONS[t];
  const [f, setF] = useState(() => ({
    date: entry?.date || E.today(), amount: entry ? amountInput(entry.amount) : '', label: entry?.label || '',
    assocId: entry?.assocId || s.associates[0]?.id || '', ref: entry?.ref || '', notes: entry?.notes || '',
  }));
  const [attachment, setAttachment] = useState(() => entry?.attachmentId ? { id: entry.attachmentId, type: entry.attachmentType } : null);
  const cleanup = useAttachmentCleanup(api, []);
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const locked = entry && E.isLocked(s, entry.date);
  const amount = parseAmount(f.amount) || 0;
  const canSave = !locked && amount > 0 && !E.isLocked(s, f.date) && (!def?.assoc || f.assocId);

  if (t === 'vatDecl') {
    return html`<${Sheet} title="Déclaration de TVA" cancelLabel="Fermer" onCancel=${onClose}>
      ${locked && html`<${LockedBanner} />`}
      <div class="card">
        <div class="big">${entry.label}</div>
        <${Line} k="TVA collectée" v=${entry.collected} />
        <${Line} k="TVA déductible" v=${entry.deductible} />
        <${Line} k="TVA déductible sur immobilisations" v=${entry.deductibleAssets} />
        ${entry.installments > 0 && html`<${Line} k="Acomptes déjà versés" v=${entry.installments} />`}
        ${entry.creditUsed > 0 && html`<${Line} k="Crédit de TVA reporté" v=${entry.creditUsed} />`}
        <${Line} k=${entry.net >= 0 ? 'TVA à payer' : 'Crédit de TVA'} v=${Math.abs(entry.net)} strong />
      </div>
      ${!locked && html`<button class="btn danger block" onClick=${async () => { if (confirm('Supprimer cette déclaration ?')) { await api.deleteOperation(entry); onClose(); } }}>Supprimer la déclaration</button>`}
    <//>`;
  }

  const save = async () => {
    const now = new Date().toISOString();
    const x = { ...(entry || {}), id: entry?.id || uid(), createdAt: entry?.createdAt || now, updatedAt: now, type: t,
      date: f.date, amount: round2(amount), label: f.label.trim() || def.label, assocId: def.assoc ? f.assocId : null, ref: f.ref, notes: f.notes,
      attachmentId: attachment?.id || null, attachmentType: attachment?.type || null };
    await api.saveOperation(x);
    cleanup.finish(x.attachmentId, entry?.attachmentId);
    onClose();
  };
  const cancel = () => { cleanup.cancel(entry?.attachmentId); onClose(); };
  return html`<${Sheet} title=${def.label} onCancel=${cancel} onDone=${save} doneDisabled=${!canSave}>
    ${locked && html`<${LockedBanner} />`}
    ${def.help && html`<div class="banner">${def.icon} <span>${def.help}</span></div>`}
    <fieldset disabled=${locked}>
      <${Section} label="Opération">
        <${DateField} label="Date" value=${f.date} onInput=${(v) => set({ date: v })} />
        <${AmountInput} label="Montant" value=${f.amount} onInput=${(v) => set({ amount: v })} />
        ${def.assoc && (s.associates.length
          ? html`<${SelectField} label="Associé" value=${f.assocId} onChange=${(v) => set({ assocId: v })} options=${Object.fromEntries(s.associates.map((a) => [a.id, a.name]))} />`
          : html`<div class="field small orange">Ajoutez d'abord les associés dans Plus → Réglages.</div>`)}
        <${TextField} label="Libellé" value=${f.label} placeholder=${def.label} left onInput=${(v) => set({ label: v })} />
        <${TextField} label="Référence" value=${f.ref} placeholder="Facultatif" onInput=${(v) => set({ ref: v })} />
      <//>
      <${AttachmentSection} attachment=${attachment} setAttachment=${setAttachment} api=${api} kind="purchase" created=${cleanup.created} />
      <${Section} label="Notes"><${TextField} value=${f.notes} placeholder="Facultatif" onInput=${(v) => set({ notes: v })} /><//>
    </fieldset>
    ${entry && !locked && html`<button class="btn danger block" onClick=${async () => { if (confirm('Supprimer cette opération ?')) { await api.deleteOperation(entry); onClose(); } }}>Supprimer</button>`}
  <//>`;
}

// ======================================================================
// Bouton « + » (saisie manuelle / document)
// ======================================================================

function AddMenu({ kind, api, onDraft }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(null);
  const [input, pick] = useFilePicker(async (file) => {
    setBusy(0);
    try {
      const { attachment, info } = await readDocument(file, kind, (p) => setBusy(p));
      const id = await api.addAttachment(attachment);
      onDraft({ ...info, attachmentId: id, attachmentType: attachment.type, fromDocument: true });
    } catch (e) { toast('Import impossible : ' + (e?.message || e)); }
    setBusy(null);
  });
  return html`
    <button class="icon-btn" aria-label="Ajouter" onClick=${() => setOpen(true)}>+</button>
    ${input}
    ${open && html`<${Sheet} title="Ajouter" cancelLabel="Fermer" onCancel=${() => setOpen(false)}>
      <div class="action-list">
        <button class="btn block" onClick=${() => { setOpen(false); pick(); }}>📄 Depuis une facture (PDF, photo, scan)</button>
        <button class="btn secondary block" onClick=${() => { setOpen(false); onDraft({}); }}>✏️ Saisie manuelle</button>
      </div>
      <p class="note">Les informations de la facture sont lues automatiquement dans l'iPhone ; il ne reste qu'à vérifier.</p>
    <//>`}
    ${busy != null && html`<${Overlay} text="Lecture du document…" progress=${busy || null} />`}`;
}

// ======================================================================
// Listes
// ======================================================================

function ExerciseSelect({ s, value, onChange }) {
  const exs = E.exercises(s).slice().reverse();
  return html`<select class="pill" value=${value} onChange=${(e) => onChange(e.target.value)}>
    ${exs.map((e) => html`<option value=${e.key}>${e.start.slice(0, 4) === e.end.slice(0, 4) ? e.start.slice(0, 4) : `${e.start.slice(0, 4)}-${e.end.slice(2, 4)}`}${s.closings?.[e.key] ? ' 🔒' : ''}</option>`)}
  </select>`;
}

function useExercise(s) {
  const current = (E.exerciseOf(s, E.today()) || E.exercises(s).slice(-1)[0])?.key;
  const [key, setKey] = useState(current);
  const ex = E.exercises(s).find((e) => e.key === key) || E.exercises(s).slice(-1)[0];
  return [ex, setKey];
}

const monthTitle = (k) => `${E.cap(E.monthName(Number(k.slice(5, 7))))} ${k.slice(0, 4)}`;

function SalesScreen({ state, api, openForm }) {
  const s = state.settings;
  const [ex, setEx] = useExercise(s);
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const franchise = s.vatRegime === 'franchise';
  const list = state.sales.filter((x) => {
    if (filter === 'pending') { if (x.paymentDate) return false; } else if (!E.inRange(x.date, ex.start, ex.end)) return false;
    const qq = q.trim().toLowerCase();
    return !qq || [x.client, x.label, x.invoiceNumber].some((v) => (v || '').toLowerCase().includes(qq));
  }).sort((a, b) => b.date.localeCompare(a.date));
  const groups = {};
  for (const x of list) (groups[x.date.slice(0, 7)] ||= []).push(x);
  const total = list.reduce((a, x) => a + (franchise ? x.ttc : x.ht), 0);
  return html`<div class="screen">
    <div class="header"><h1>Ventes</h1>${filter !== 'pending' && html`<${ExerciseSelect} s=${s} value=${ex.key} onChange=${setEx} />`}
      <${AddMenu} kind="sale" api=${api} onDraft=${(d) => openForm({ type: 'sale', draft: d })} /></div>
    <div class="segmented">${[['all', 'Toutes'], ['pending', 'Non encaissées']].map(([k, l]) => html`<button class=${filter === k ? 'on' : ''} onClick=${() => setFilter(k)}>${l}</button>`)}</div>
    <input class="search" type="search" placeholder="Rechercher (client, nature, n°)" value=${q} onInput=${(e) => setQ(e.target.value)} />
    <div class="card" style="margin-top:10px;padding:12px 16px"><div class="line strong"><span class="k">${filter === 'pending' ? 'Reste à encaisser (TTC)' : `Chiffre d'affaires${franchise ? '' : ' HT'}`}</span><span class="v">${eur(filter === 'pending' ? list.reduce((a, x) => a + x.ttc, 0) : total)}</span></div></div>
    ${!list.length && html`<div class="empty"><div class="ico">💶</div>Aucune vente.<br/>Touchez + pour en ajouter une.</div>`}
    ${Object.keys(groups).sort().reverse().map((k) => html`
      <div class="group-title"><span>${monthTitle(k)}</span><span>${eur(groups[k].reduce((a, x) => a + (franchise ? x.ttc : x.ht), 0))}${franchise ? '' : ' HT'}</span></div>
      <div class="list">${groups[k].map((x) => html`
        <button class="item" onClick=${() => openForm({ type: 'sale', entry: x })}>
          <div class="main">
            <div class="t1">${x.client}${x.attachmentId ? ' 📎' : ''}${E.isLocked(s, x.date) ? ' 🔒' : ''}</div>
            <div class="t2">${[x.label, x.invoiceNumber].filter(Boolean).join(' · ')}</div>
            ${x.paymentDate ? html`<div class="t3">Facturée le ${frDate(x.date)} · encaissée le ${frDate(x.paymentDate)}</div>` : html`<div class="t3 orange">Facturée le ${frDate(x.date)} · en attente</div>`}
          </div>
          <div class="amount"><div class=${x.paymentDate ? '' : 'orange'}>${eur(x.ttc)}</div>${!franchise && html`<div class="tiny muted">${eur(x.ht)} HT</div>`}</div>
        </button>`)}</div>`)}
  </div>`;
}

function PurchasesScreen({ state, api, openForm }) {
  const s = state.settings;
  const [ex, setEx] = useExercise(s);
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const list = state.purchases.filter((x) => {
    if (filter === 'pending') { if (x.paymentDate) return false; } else if (!E.inRange(x.date, ex.start, ex.end)) return false;
    const qq = q.trim().toLowerCase();
    return !qq || [x.supplier, x.label, x.invoiceNumber].some((v) => (v || '').toLowerCase().includes(qq));
  }).sort((a, b) => b.date.localeCompare(a.date));
  const groups = {};
  for (const x of list) (groups[x.date.slice(0, 7)] ||= []).push(x);
  const missing = list.filter((x) => !x.attachmentId).length;
  return html`<div class="screen">
    <div class="header"><h1>Achats</h1>${filter !== 'pending' && html`<${ExerciseSelect} s=${s} value=${ex.key} onChange=${setEx} />`}
      <${AddMenu} kind="purchase" api=${api} onDraft=${(d) => openForm({ type: 'purchase', draft: d })} /></div>
    <div class="segmented">${[['all', 'Tous'], ['pending', 'À payer']].map(([k, l]) => html`<button class=${filter === k ? 'on' : ''} onClick=${() => setFilter(k)}>${l}</button>`)}</div>
    <input class="search" type="search" placeholder="Rechercher (fournisseur, nature, n°)" value=${q} onInput=${(e) => setQ(e.target.value)} />
    <div class="card" style="margin-top:10px;padding:12px 16px">
      <div class="line strong"><span class="k">${filter === 'pending' ? 'Reste à payer (TTC)' : 'Total TTC'}</span><span class="v">${eur(list.reduce((a, x) => a + x.ttc, 0))}</span></div>
      ${missing > 0 && html`<div class="small orange" style="margin-top:4px">⚠️ ${missing} achat${missing > 1 ? 's' : ''} sans justificatif</div>`}
    </div>
    ${!list.length && html`<div class="empty"><div class="ico">🧾</div>Aucun achat.<br/>Touchez + pour importer une facture.</div>`}
    ${Object.keys(groups).sort().reverse().map((k) => html`
      <div class="group-title"><span>${monthTitle(k)}</span><span>${eur(groups[k].reduce((a, x) => a + x.ttc, 0))}</span></div>
      <div class="list">${groups[k].map((x) => html`
        <button class="item" onClick=${() => openForm({ type: 'purchase', entry: x })}>
          <div class="emoji">${PURCHASE_KINDS[x.kind]?.icon || '🧾'}</div>
          <div class="main">
            <div class="t1">${x.supplier}${x.attachmentId ? ' 📎' : ''}${E.isLocked(s, x.date) ? ' 🔒' : ''}</div>
            <div class="t2">${x.label || PURCHASE_KINDS[x.kind]?.label}</div>
            ${x.paymentDate ? html`<div class="t3">${frDate(x.date)}${x.paidBy && x.paidBy !== 'company' ? ` · payé par ${s.associates.find((a) => a.id === x.paidBy)?.name || 'un associé'}` : ''}</div>` : html`<div class="t3 orange">${frDate(x.date)} · à payer</div>`}
          </div>
          <div class="amount">${eur(x.ttc)}</div>
        </button>`)}</div>`)}
  </div>`;
}

function OperationsScreen({ state, api, openForm }) {
  const s = state.settings;
  const data = useData(state);
  const [ex, setEx] = useExercise(s);
  const [choosing, setChoosing] = useState(false);
  const cash = E.cashBalance(data);
  const list = state.operations.filter((o) => E.inRange(o.date, ex.start, ex.end)).sort((a, b) => b.date.localeCompare(a.date));
  const groups = [
    ['Capital et associés', ['capital', 'assocIn', 'assocOut']],
    ['Impôts et taxes', s.vatRegime === 'franchise' ? ['isPay', 'cfe', 'tax'] : ['vatPay', ...(s.vatRegime === 'simplifie' ? ['vatInstallment'] : []), 'vatRefund', 'isPay', 'cfe', 'tax']],
    ['Banque et emprunts', ['bankFees', 'loanIn', 'loanOut', 'interest']],
    ['Rémunération', ['salary', 'social']],
    ['Autres', ['otherIn', 'otherOut']],
  ];
  return html`<div class="screen">
    <div class="header"><h1>Banque</h1><${ExerciseSelect} s=${s} value=${ex.key} onChange=${setEx} />
      <button class="icon-btn" aria-label="Ajouter" onClick=${() => setChoosing(true)}>+</button></div>
    <div class="card">
      <${Line} k="Solde du compte bancaire (calculé)" v=${cash.bank} strong />
      ${cash.cash !== 0 && html`<${Line} k="Caisse (espèces)" v=${cash.cash} />`}
      <div class="note">Ici : les mouvements qui n'ont pas de facture (capital, apports d'associés, TVA, impôts, frais bancaires, emprunt…). Les ventes et achats se saisissent dans leurs onglets.</div>
    </div>
    ${!list.length && html`<div class="empty"><div class="ico">🏦</div>Aucune opération.<br/>Commencez par le dépôt du capital.</div>`}
    ${list.length > 0 && html`<div class="list">${list.map((o) => {
      const d = OPERATIONS[o.type];
      const isDecl = o.type === 'vatDecl';
      const out = isDecl ? false : ['512000', '530000'].includes(d?.credit);
      return html`<button class="item" onClick=${() => openForm({ type: 'operation', entry: o })}>
        <div class="emoji">${isDecl ? '🧮' : d?.icon}</div>
        <div class="main"><div class="t1">${o.label || d?.label}${E.isLocked(s, o.date) ? ' 🔒' : ''}</div>
          <div class="t3">${frDate(o.date)}${o.assocId ? ' · ' + (s.associates.find((a) => a.id === o.assocId)?.name || '') : ''}${isDecl ? ' · écriture de TVA (sans mouvement bancaire)' : ''}</div></div>
        <div class="amount ${isDecl ? 'muted' : out ? 'red' : 'green'}">${isDecl ? eur(o.net) : (out ? '−' : '+') + eur(o.amount)}</div>
      </button>`;
    })}</div>`}
    ${choosing && html`<${Sheet} title="Nouvelle opération" cancelLabel="Fermer" onCancel=${() => setChoosing(false)}>
      ${groups.map(([title, keys]) => html`<div class="group-title"><span>${title}</span></div>
        <div class="list">${keys.map((k) => html`<button class="item" onClick=${() => { setChoosing(false); openForm({ type: 'operation', opType: k }); }}>
          <div class="emoji">${OPERATIONS[k].icon}</div><div class="main"><div class="t1">${OPERATIONS[k].label}</div>${OPERATIONS[k].help && html`<div class="t2">${OPERATIONS[k].help}</div>`}</div></button>`)}</div>`)}
    <//>`}
  </div>`;
}

// ======================================================================
// Accueil
// ======================================================================

function Dashboard({ state, api, setTab, openPlus }) {
  const s = state.settings;
  const data = useData(state);
  const [ex, setEx] = useExercise(s);
  const est = useMemo(() => E.estimate(data, ex), [data, ex.key]);
  const cash = E.cashBalance(data);
  const [bankReal, setBankReal] = useState('');
  const franchise = s.vatRegime === 'franchise';
  const unpaidSales = state.sales.filter((x) => !x.paymentDate);
  const unpaidPurch = state.purchases.filter((x) => !x.paymentDate);
  const assoc = E.associateBalances(data, ex).filter((a) => a.amount);
  const todayS = E.today();
  const endedOpen = E.exercises(s).filter((e) => e.end < todayS && !s.closings?.[e.key]);
  const hasData = state.sales.length + state.purchases.length + state.operations.length > 0;
  const ageDays = s.lastBackup ? E.daysBetween(s.lastBackup, todayS) : Infinity;

  // TVA de la période en cours
  let vatCard = null;
  if (!franchise) {
    const periods = [...E.vatPeriods(s, Number(todayS.slice(0, 4)) - 1), ...E.vatPeriods(s, Number(todayS.slice(0, 4)))];
    const declared = new Set(state.operations.filter((o) => o.type === 'vatDecl').map((o) => o.periodStart));
    const pendingPeriods = periods.filter((p) => p.end < todayS && !declared.has(p.start) && p.end >= s.firstStart);
    const current = periods.find((p) => p.start <= todayS && todayS <= p.end);
    const cur = current ? E.vatSummary(data, current.start, current.end) : null;
    vatCard = html`<${Card} title="TVA" ico="🧮">
      ${pendingPeriods.length > 0 && html`<div class="small orange" style="margin-bottom:6px">⚠️ ${pendingPeriods.length} période(s) terminée(s) non déclarée(s) dans l'app : ${pendingPeriods.slice(0, 3).map((p) => p.label).join(', ')}${pendingPeriods.length > 3 ? '…' : ''}</div>`}
      ${cur && html`<${Line} k=${`En cours : ${current.label}`} v=${cur.net} strong cls=${cur.net >= 0 ? 'indigo' : 'green'} />
        <div class="note">${cur.net >= 0 ? 'TVA à reverser estimée' : 'Crédit de TVA estimé'} : collectée ${eur(cur.collected)}, déductible ${eur(cur.deductible + cur.deductibleAssets)}.</div>`}
      <button class="link" style="margin-top:8px" onClick=${() => openPlus('tva')}>Détail et déclaration →</button>
    <//>`;
  }

  const chart = [];
  for (let d = ex.start.slice(0, 8) + '01'; d <= ex.end && chart.length < 24; d = E.addMonths(d, 1)) {
    const a = d < ex.start ? ex.start : d, b0 = E.addDays(E.addMonths(d, 1), -1), b = b0 > ex.end ? ex.end : b0;
    const ca = state.sales.filter((x) => E.inRange(x.date, a, b)).reduce((t, x) => t + (franchise ? x.ttc : x.ht), 0);
    const ch = state.purchases.filter((x) => E.inRange(x.date, a, b) && !PURCHASE_KINDS[x.kind]?.asset).reduce((t, x) => t + (franchise ? x.ttc : x.ht), 0);
    chart.push({ label: E.monthName(Number(d.slice(5, 7))).slice(0, 4), ca, achats: ch });
  }
  const year = todayS.slice(0, 4);
  const caYear = state.sales.filter((x) => x.date.startsWith(year)).reduce((t, x) => t + x.ttc, 0);
  const caYearServices = state.sales.filter((x) => x.date.startsWith(year) && SALE_KINDS[x.kind]?.service).reduce((t, x) => t + x.ttc, 0);

  return html`<div class="screen">
    <div class="header"><h1>${s.companyName || 'Accueil'}</h1><${ExerciseSelect} s=${s} value=${ex.key} onChange=${setEx} /></div>
    ${isIOS && !isStandalone() && html`<div class="banner warn">📲 <span><b>Installez l'app :</b> bouton Partager de Safari, puis « <b>Sur l'écran d'accueil</b> ». Utilisez ensuite toujours cette icône.</span></div>`}
    ${endedOpen.length > 0 && html`<div class="banner warn">📕 <span>L'${endedOpen[0].label.toLowerCase()} est terminé. <button class="link" onClick=${() => openPlus('closing')}>Préparer la clôture</button></span></div>`}
    ${hasData && ageDays > 30 && html`<div class="banner">💾 <span>${s.lastBackup ? `Dernière sauvegarde il y a ${ageDays} jours.` : 'Aucune sauvegarde pour l’instant.'} <button class="link" onClick=${() => openPlus('backup')}>Sauvegarder</button></span></div>`}
    ${!hasData && html`<${Card} title="Premiers pas" ico="👋">
      <ol class="small" style="margin:0;padding-left:18px;line-height:1.7">
        <li>Onglet <b>Banque</b> : enregistrez le <b>dépôt du capital</b>.</li>
        <li>Onglet <b>Achats</b> : ajoutez vos factures (photo ou PDF), y compris les frais de création.</li>
        <li>Onglet <b>Ventes</b> : ajoutez chaque facture client.</li>
        <li>Chaque mois, comparez le solde calculé avec votre relevé bancaire (ci-dessous).</li>
      </ol>
    <//>`}

    <${Card} title="Trésorerie" ico="🏦">
      <${Line} k="Solde bancaire calculé" v=${cash.bank} strong cls=${cash.bank < 0 ? 'red' : ''} />
      <label class="field" style="padding:0;margin-top:6px"><span class="small muted">Solde sur votre relevé</span>
        <input type="text" inputmode="decimal" class="num" placeholder="0,00" value=${bankReal} onInput=${(e) => setBankReal(e.target.value)} /><span class="suffix">€</span></label>
      ${parseAmount(bankReal) != null && (() => {
        const diff = round2(parseAmount(bankReal) - cash.bank);
        return Math.abs(diff) < 0.01 ? html`<div class="small green">✓ Tout est saisi : le solde correspond à votre banque.</div>`
          : html`<div class="small orange">Écart de ${eur(diff)} : ${diff > 0 ? 'un encaissement ou un apport' : 'un paiement ou des frais'} n'est sans doute pas encore saisi (ou une date de paiement manque).</div>`;
      })()}
    <//>

    <${Card} title=${ex.label} ico="📊">
      <div class="grid2">
        <${Stat} label=${franchise ? "Chiffre d'affaires" : "Chiffre d'affaires HT"} value=${est.ca} cls="green" />
        <${Stat} label="Charges" value=${est.charges + est.depreciationEstimate} cls="red" />
        <${Stat} label="Résultat avant impôt" value=${est.resultatAvantImpotEstime} />
        <${Stat} label="Impôt sur les sociétés" value=${est.isEstime} cls="indigo" />
      </div>
      <div class="divider"></div>
      <${Line} k=${est.closed ? 'Résultat net' : 'Résultat net estimé'} v=${est.resultatNetEstime} strong />
      ${!est.closed && html`<div class="note">Estimation : le stock non vendu n'est pris en compte qu'à la clôture (des achats de marchandises encore en stock font baisser le résultat en attendant). IS estimé au taux PME (15 % puis 25 %).</div>`}
    <//>

    ${vatCard}

    <${Card} title="Évolution" ico="📈"><${BarChart} data=${chart} labels=${[franchise ? 'Ventes facturées' : 'Ventes HT', franchise ? 'Achats et frais' : 'Achats et frais HT']} /><//>

    ${(unpaidSales.length > 0 || unpaidPurch.length > 0) && html`<${Card} title="À encaisser / à payer" ico="⏳">
      ${unpaidSales.length > 0 && html`<${Line} k=${`${unpaidSales.length} facture(s) client à encaisser`} v=${unpaidSales.reduce((a, x) => a + x.ttc, 0)} cls="orange" />`}
      ${unpaidPurch.length > 0 && html`<${Line} k=${`${unpaidPurch.length} facture(s) fournisseur à payer`} v=${unpaidPurch.reduce((a, x) => a + x.ttc, 0)} cls="red" />`}
    <//>`}

    ${assoc.length > 0 && html`<${Card} title="Comptes courants d'associés" ico="🤝">
      ${assoc.map((a) => html`<${Line} k=${a.amount > 0 ? `La société doit à ${a.name}` : `${a.name} doit à la société`} v=${Math.abs(a.amount)} />`)}
      <div class="note">Argent avancé par les associés (apports, notes de frais) et pas encore remboursé.</div>
    <//>`}

    ${franchise && html`<${Card} title=${`Franchise de TVA ${year}`} ico="🎯">
      <div class="row small"><span>Ventes de marchandises</span><span class="spacer"></span><span class="muted num">${eur(caYear)} / ${eur(85000)}</span></div>
      <div class="bar"><div style="width:${Math.min(100, caYear / 850)}%;background:${caYear > 68000 ? 'var(--orange)' : 'var(--green)'}"></div></div>
      ${caYearServices > 0 && html`<div class="row small"><span>Services</span><span class="spacer"></span><span class="muted num">${eur(caYearServices)} / ${eur(37500)}</span></div>
        <div class="bar"><div style="width:${Math.min(100, caYearServices / 375)}%;background:${caYearServices > 30000 ? 'var(--orange)' : 'var(--green)'}"></div></div>`}
      <div class="note">Au-delà, la société doit facturer la TVA : passez alors en réel dans les réglages.</div>
    <//>`}
  </div>`;
}

// ======================================================================
// Onglet « Plus » : TVA, documents, clôture, réglages, sauvegarde, aide
// ======================================================================

function ShareReady({ ready, onClose, onShared }) {
  const share = async () => {
    const { blob, name } = ready;
    const file = new File([blob], name, { type: blob.type || 'application/octet-stream' });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); onShared?.(); onClose(); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    onShared?.(); onClose();
  };
  return html`<${Sheet} title="Fichier prêt" cancelLabel="Fermer" onCancel=${onClose}>
    <div class="card" style="text-align:center">
      <div style="font-size:40px">${ready.name.endsWith('.zip') ? '🗂️' : ready.name.endsWith('.pdf') ? '📄' : ready.name.endsWith('.txt') ? '🧾' : '📊'}</div>
      <div class="bold" style="margin:6px 0 2px;word-break:break-all">${ready.name}</div>
      <div class="tiny muted">${(ready.blob.size / 1024 / 1024).toFixed(2)} Mo</div>
    </div>
    <button class="btn block" onClick=${share}>Partager / Enregistrer dans Fichiers</button>
  <//>`;
}

function useJob() {
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(null);
  const run = async (fn, extra = {}) => {
    setBusy(true);
    try { setReady({ ...(await fn()), ...extra }); } catch (e) { console.error(e); toast('Erreur : ' + (e?.message || e)); }
    setBusy(false);
  };
  return { busy, ready, setReady, run };
}

function TVAPage({ state, api, openForm }) {
  const s = state.settings;
  const data = useData(state);
  const [year, setYear] = useState(Number(E.today().slice(0, 4)));
  const periods = E.vatPeriods(s, year);
  const defaultIdx = Math.max(0, periods.findIndex((p) => p.end >= E.today()) - 1);
  const [idx, setIdx] = useState(defaultIdx);
  if (s.vatRegime === 'franchise') return html`<div class="card"><p>La société est en <b>franchise en base de TVA</b> : aucune déclaration de TVA à faire. Vos factures doivent porter la mention « TVA non applicable, art. 293 B du CGI ».</p></div>`;
  const p = periods[Math.min(idx, periods.length - 1)];
  if (!p) return html`<div class="card">Aucune période.</div>`;
  const raw = E.vatSummary(data, p.start, p.end);
  const carried = E.vatCreditBefore(data, p.start);
  const v = { ...raw, net: round2(raw.net - carried) };
  const existing = state.operations.find((o) => o.type === 'vatDecl' && o.periodStart === p.start);
  const locked = E.isLocked(s, p.end);
  const record = async () => {
    const now = new Date().toISOString();
    await api.saveOperation({ id: uid(), type: 'vatDecl', date: p.end, periodStart: p.start, periodEnd: p.end, label: p.label, createdAt: now,
      collected: v.collected, deductible: v.deductible, deductibleAssets: v.deductibleAssets, installments: v.installments, creditUsed: carried, net: v.net, amount: Math.abs(v.net) });
    toast('Déclaration enregistrée');
  };
  return html`
    <div class="toolbar">
      <select class="pill" value=${year} onChange=${(e) => { setYear(Number(e.target.value)); setIdx(0); }}>${[0, 1, 2].map((i) => { const y = Number(E.today().slice(0, 4)) - i; return html`<option value=${y}>${y}</option>`; })}</select>
      <select class="pill" value=${idx} onChange=${(e) => setIdx(Number(e.target.value))}>${periods.map((pp, i) => html`<option value=${i}>${pp.label}</option>`)}</select>
    </div>
    <div class="card">
      <div class="card-title"><span class="ico">🧮</span>${p.label}</div>
      <div class="small muted" style="margin-bottom:6px">Du ${frDate(p.start)} au ${frDate(p.end)}</div>
      ${Object.entries(v.byRate).sort((a, b) => b[0] - a[0]).map(([r, x]) => html`
        <${Line} k=${`Ventes à ${r.replace('.', ',')} % — base HT`} v=${x.base} /><${Line} k=${`   TVA collectée à ${r.replace('.', ',')} %`} v=${x.vat} />`)}
      <${Line} k="Total TVA collectée" v=${v.collected} strong />
      <div class="divider"></div>
      <${Line} k="TVA déductible (achats, frais)" v=${v.deductible} />
      <${Line} k="TVA déductible sur immobilisations" v=${v.deductibleAssets} />
      ${v.installments > 0 && html`<${Line} k="Acomptes déjà versés" v=${v.installments} />`}
      ${carried > 0 && html`<${Line} k="Crédit de TVA reporté (périodes précédentes)" v=${carried} />`}
      <div class="divider"></div>
      <${Line} k=${v.net >= 0 ? 'TVA à payer' : 'Crédit de TVA'} v=${Math.abs(v.net)} strong cls=${v.net >= 0 ? 'indigo' : 'green'} />
      <div class="note">Les ventes de biens comptent à la date de facture ; les prestations de services à la date d'encaissement${s.vatOnDebits ? ' (sauf option pour les débits, activée)' : ''}. La TVA des achats de services est déductible une fois payés.</div>
    </div>
    ${existing ? html`<div class="banner">✅ <span>Déclaration enregistrée dans la comptabilité (${eur(existing.net)}). <button class="link" onClick=${() => openForm({ type: 'operation', entry: existing })}>Voir</button></span></div>`
      : html`<div class="action-list">
        <button class="btn block" disabled=${locked || p.end > E.today()} onClick=${record}>J'ai fait cette déclaration : l'enregistrer</button>
        ${p.end > E.today() && html`<div class="small muted" style="text-align:center">Disponible à la fin de la période.</div>`}
      </div>`}
    ${existing && existing.net > 0 && !state.operations.some((o) => o.type === 'vatPay' && o.ref === existing.id) && html`
      <button class="btn secondary block" style="margin-top:10px" onClick=${async () => { await api.saveOperation({ id: uid(), type: 'vatPay', date: E.today(), amount: existing.net, label: `Paiement TVA ${p.label}`, ref: existing.id, createdAt: new Date().toISOString() }); toast('Paiement enregistré'); }}>Enregistrer le paiement de ${eur(existing.net)} (aujourd'hui)</button>`}
    <div class="card small" style="margin-top:14px">
      <b>Comment déclarer ?</b><br/>
      Sur impots.gouv.fr → espace professionnel → Déclarer → TVA. Reportez les montants ci-dessus (bases HT par taux, TVA déductible). Le paiement se fait en même temps, par prélèvement.
      ${s.vatRegime === 'simplifie' ? html`<br/><br/>Régime simplifié : acomptes en juillet (55 % de la TVA de l'année précédente) et en décembre (40 %), puis déclaration annuelle CA12 début mai. Enregistrez les acomptes dans Banque → « Acompte de TVA ».` : html`<br/><br/>Régime normal : déclaration CA3 chaque mois, à une date comprise entre le 15 et le 24 du mois suivant (indiquée dans votre espace professionnel).`}
    </div>`;
}

function DocumentsPage({ state, api }) {
  const s = state.settings;
  const data = useData(state);
  const [ex, setEx] = useExercise(s);
  const { busy, ready, setReady, run } = useJob();
  const c = useMemo(() => E.checks(data, ex), [data, ex.key]);
  const closed = !!s.closings?.[ex.end];
  return html`
    <div class="toolbar"><span class="muted small">Exercice</span><${ExerciseSelect} s=${s} value=${ex.key} onChange=${setEx} /></div>
    <div class="card">
      <div class="card-title"><span class="ico">${c.issues.length ? '⛔️' : '✅'}</span>Contrôles</div>
      <div class="small">${c.totals.entries} écritures · débits ${eur(c.totals.debit)} = crédits ${eur(c.totals.credit)}</div>
      ${c.issues.map((i) => html`<div class="small red" style="margin-top:4px">• ${i}</div>`)}
      ${c.warnings.map((w) => html`<div class="small orange" style="margin-top:4px">• ${w}</div>`)}
      ${!closed && html`<div class="small muted" style="margin-top:6px">Exercice non clôturé : documents provisoires.</div>`}
    </div>
    <div class="action-list">
      <button class="btn block" onClick=${() => run(() => R.buildDossier(data, ex, api.getAttachment))}>🗂️ Dossier complet pour le comptable (.zip)</button>
      <button class="btn secondary block" onClick=${() => run(async () => E.fec(data, ex))}>🧾 Fichier des écritures comptables (FEC)</button>
      <button class="btn secondary block" onClick=${() => run(() => R.buildPDF(data, ex))}>📄 États comptables (PDF)</button>
      <button class="btn secondary block" onClick=${() => run(async () => R.buildXLSX(data, ex))}>📊 Tableur Excel (journal, grand livre, balance…)</button>
    </div>
    <div class="card small" style="margin-top:14px">
      <b>Que contient quoi ?</b>
      <div class="help-item"><b>FEC</b><span>Fichier officiel exigé par l'administration fiscale en cas de contrôle. Il contient toutes les écritures. Les comptables l'importent directement dans leur logiciel. Vous pouvez vérifier sa conformité avec l'outil gratuit « Test Compta Demat » de la DGFiP.</span></div>
      <div class="help-item"><b>PDF</b><span>Compte de résultat, bilan simplifié, balance, registres des ventes et achats, journal : lisible par tous.</span></div>
      <div class="help-item"><b>Excel</b><span>Les mêmes données, exploitables, plus le grand livre et le détail de la TVA.</span></div>
      <div class="help-item"><b>Dossier complet</b><span>Tout ce qui précède + toutes les factures renommées. C'est ce qu'il faut envoyer à un comptable.</span></div>
    </div>
    ${busy && html`<${Overlay} text="Préparation…" />`}
    ${ready && html`<${ShareReady} ready=${ready} onClose=${() => setReady(null)} />`}`;
}

function ClosingPage({ state, api }) {
  const s = state.settings;
  const data = useData(state);
  const exs = E.exercises(s);
  const firstOpen = exs.find((e) => !s.closings?.[e.key]) || exs[exs.length - 1];
  const [key, setKey] = useState(firstOpen?.key);
  const ex = exs.find((e) => e.key === key) || firstOpen;
  const closed = s.closings?.[ex.key];
  const prev = exs.find((e) => e.end === E.addDays(ex.start, -1));
  const prevOpen = prev && !s.closings?.[prev.key];
  const est = E.estimate(data, ex);
  const prevStock = prev ? (s.closings?.[prev.key]?.stock || 0) : 0;
  const [stock, setStock] = useState(closed ? amountInput(closed.stock) : '');
  const stockV = parseAmount(stock) || 0;
  const before = round2(est.resultatAvantImpotEstime + stockV - prevStock);
  const isCalc = E.corporateTax(before, ex, s);
  const [isText, setIsText] = useState('');
  const isV = isText === '' ? isCalc : (parseAmount(isText) || 0);
  const assets = state.purchases.filter((p) => PURCHASE_KINDS[p.kind]?.asset && p.date <= ex.end).map((p) => ({ p, dot: E.depreciation(p, ex, s) })).filter((x) => x.dot > 0);
  const hasStockPurchases = state.purchases.some((p) => p.kind === 'stock' || p.kind === 'raw');
  const unpaidS = state.sales.filter((x) => x.date <= ex.end && (!x.paymentDate || x.paymentDate > ex.end)).length;
  const unpaidP = state.purchases.filter((x) => x.date <= ex.end && (!x.paymentDate || x.paymentDate > ex.end)).length;
  const ended = ex.end < E.today();

  const doClose = () => {
    if (!confirm(`Clôturer l'${ex.label.toLowerCase()} ? Les pièces de cette période ne pourront plus être modifiées.`)) return;
    const closings = { ...s.closings, [ex.key]: { stock: round2(stockV), is: round2(isV), closedAt: new Date().toISOString() } };
    api.updateSettings({ closings, lockDate: s.lockDate && s.lockDate > ex.end ? s.lockDate : ex.end });
    toast('Exercice clôturé');
  };
  const reopen = () => {
    if (!confirm("Rouvrir l'exercice ? À ne faire que pour corriger une erreur avant d'avoir transmis les comptes.")) return;
    const closings = { ...s.closings }; delete closings[ex.key];
    const lastClosed = Object.keys(closings).sort().pop() || '';
    api.updateSettings({ closings, lockDate: lastClosed });
    toast('Exercice rouvert');
  };

  return html`
    <div class="toolbar"><span class="muted small">Exercice</span>
      <select class="pill" value=${ex.key} onChange=${(e) => setKey(e.target.value)}>${exs.slice().reverse().map((e) => html`<option value=${e.key}>${e.label}${s.closings?.[e.key] ? ' 🔒' : ''}</option>`)}</select></div>
    ${closed ? html`
      <div class="card"><div class="card-title"><span class="ico">🔒</span>Exercice clôturé le ${frDate(closed.closedAt.slice(0, 10))}</div>
        <${Line} k="Stock final" v=${closed.stock} /><${Line} k="Impôt sur les sociétés" v=${closed.is} /><${Line} k="Résultat net" v=${est.resultat} strong />
        <div class="note">Les documents définitifs sont disponibles dans Plus → Documents.</div></div>
      <div class="card small"><b>Et maintenant ?</b>
        <div class="help-item"><b>Liasse fiscale et IS</b><span>Déclaration de résultats (2065 et annexes) à déposer en ligne, en général début mai pour une clôture au 31 décembre. Le solde d'IS se paie à la même date.</span></div>
        <div class="help-item"><b>Approbation des comptes</b><span>Décision des associés dans les 6 mois suivant la clôture (affectation du résultat).</span></div>
        <div class="help-item"><b>Dépôt au greffe</b><span>Comptes annuels à déposer dans le mois qui suit l'approbation (option de confidentialité possible).</span></div>
        <div class="help-item"><span>Ces étapes nécessitent un logiciel de liasse ou un expert-comptable : envoyez-lui le dossier complet.</span></div>
      </div>
      <button class="btn danger block" onClick=${reopen}>Rouvrir l'exercice</button>`
    : html`
      ${!ended && html`<div class="banner">ℹ️ <span>Cet exercice n'est pas terminé (fin le ${frDate(ex.end)}). Vous pouvez préparer la clôture, mais ne clôturez qu'après la date de fin.</span></div>`}
      ${prevOpen && html`<div class="banner warn">⚠️ <span>Clôturez d'abord l'exercice précédent.</span></div>`}
      <div class="card"><div class="card-title"><span class="ico">1️⃣</span>Vérifier les factures</div>
        <div class="small">${unpaidS} facture(s) client non encaissée(s) et ${unpaidP} facture(s) fournisseur non payée(s) à la fin de l'exercice. Vérifiez que c'est exact (sinon, ajoutez les dates de paiement).</div>
        <div class="small" style="margin-top:6px">Comparez aussi le solde bancaire calculé au ${frDate(ex.end)} avec votre relevé : <b>${eur(E.cashBalance(data, ex.end).bank)}</b>.</div></div>
      <div class="card"><div class="card-title"><span class="ico">2️⃣</span>Stock final</div>
        <div class="small muted" style="margin-bottom:6px">Valeur, au prix d'achat HT, des marchandises encore en stock le ${frDate(ex.end)} (faites l'inventaire). ${hasStockPurchases ? '' : 'Laissez 0 si vous n’avez pas de stock.'}${prevStock ? ` Stock de début : ${eur(prevStock)}.` : ''}</div>
        <label class="field" style="padding:0"><span>Stock final</span><input type="text" inputmode="decimal" class="num" placeholder="0,00" value=${stock} onInput=${(e) => setStock(e.target.value)} /><span class="suffix">€</span></label></div>
      <div class="card"><div class="card-title"><span class="ico">3️⃣</span>Amortissements (automatiques)</div>
        ${assets.length ? assets.map(({ p, dot }) => html`<${Line} k=${`${p.label || PURCHASE_KINDS[p.kind].label} (${p.supplier})`} v=${dot} />`) : html`<div class="small muted">Aucun matériel à amortir.</div>`}</div>
      <div class="card"><div class="card-title"><span class="ico">4️⃣</span>Impôt sur les sociétés</div>
        <${Line} k="Résultat avant impôt" v=${before} strong />
        <label class="field" style="padding:0"><span>IS de l'exercice</span><input type="text" inputmode="decimal" class="num" placeholder=${amountInput(isCalc)} value=${isText} onInput=${(e) => setIsText(e.target.value)} /><span class="suffix">€</span></label>
        <div class="note">Calcul proposé : ${eur(isCalc)} (${s.isReduced ? '15 % jusqu’à 42 500 € de bénéfice, puis 25 %' : '25 %'}). Si votre comptable vous donne un autre montant, saisissez-le.</div>
        <${Line} k="Résultat net" v=${round2(before - isV)} strong /></div>
      <button class="btn success block" disabled=${prevOpen || !ended} onClick=${doClose}>Clôturer l'exercice</button>
      <p class="note">La clôture enregistre le stock, les amortissements et l'impôt, verrouille la période (plus aucune modification possible) et prépare l'exercice suivant.</p>`}`;
}

function SettingsPage({ state, api }) {
  const s = state.settings;
  const up = (p) => api.updateSettings(p);
  const [newAssoc, setNewAssoc] = useState('');
  const anyClosed = Object.keys(s.closings || {}).length > 0;
  const used = (id) => state.purchases.some((p) => p.paidBy === id) || state.operations.some((o) => o.assocId === id);
  return html`
    <${Section} label="Société" help="Ces informations figurent sur les documents comptables.">
      <${TextField} label="Nom" value=${s.companyName} onInput=${(v) => up({ companyName: v })} />
      <${SelectField} label="Forme" value=${s.legalForm} onChange=${(v) => up({ legalForm: v })} options=${{ SAS: 'SAS', SASU: 'SASU' }} />
      <${TextField} label="SIREN" value=${s.siren} inputmode="numeric" onInput=${(v) => up({ siren: v })} />
      <${TextField} label="RCS (ville)" value=${s.rcs} onInput=${(v) => up({ rcs: v })} />
      <${TextField} label="Capital (€)" value=${s.capital} inputmode="decimal" onInput=${(v) => up({ capital: v })} />
      <${TextField} label="Adresse du siège" value=${s.address} onInput=${(v) => up({ address: v })} />
      <${TextField} label="N° TVA intracom." value=${s.vatNumber} autocap="characters" onInput=${(v) => up({ vatNumber: v })} />
      <${TextField} label="Président(e)" value=${s.president} autocap="words" onInput=${(v) => up({ president: v })} />
    <//>
    <${Section} label="Premier exercice" help=${anyClosed ? 'Un exercice est clôturé : les dates ne sont plus modifiables.' : 'Les exercices suivants durent 12 mois.'}>
      <fieldset disabled=${anyClosed}>
        <${DateField} label="Début" value=${s.firstStart} onInput=${(v) => up({ firstStart: v })} />
        <${DateField} label="Fin" value=${s.firstEnd} onInput=${(v) => up({ firstEnd: v })} />
      </fieldset>
    <//>
    <${Section} label="TVA">
      <${SelectField} label="Régime" value=${s.vatRegime} onChange=${(v) => up({ vatRegime: v })} options=${VAT_LABEL} />
      ${s.vatRegime === 'normal' && html`<${SelectField} label="Déclaration" value=${s.vatPeriod} onChange=${(v) => up({ vatPeriod: v })} options=${{ monthly: 'Mensuelle', quarterly: 'Trimestrielle (TVA < 4 000 €/an)' }} />`}
      ${s.vatRegime !== 'franchise' && html`<${Toggle} label="Option TVA sur les débits (services)" checked=${s.vatOnDebits} onChange=${(v) => up({ vatOnDebits: v })} />`}
    <//>
    <${Section} label="Impôt sur les sociétés" help="Taux réduit de 15 % jusqu'à 42 500 € de bénéfice si le CA est inférieur à 10 M€ et le capital entièrement libéré et détenu à 75 % au moins par des personnes physiques.">
      <${Toggle} label="Taux réduit PME (15 %)" checked=${s.isReduced} onChange=${(v) => up({ isReduced: v })} />
    <//>
    <div class="form-section"><div class="label">Associés</div>
      <div class="fields">
        ${s.associates.map((a) => html`<div class="field"><input class="left" value=${a.name} onInput=${(e) => up({ associates: s.associates.map((x) => x.id === a.id ? { ...x, name: e.target.value } : x) })} />
          ${!used(a.id) && html`<button class="link red" style="color:var(--red)" onClick=${() => up({ associates: s.associates.filter((x) => x.id !== a.id) })}>Retirer</button>`}</div>`)}
        <div class="field"><input class="left" placeholder="Ajouter un associé" value=${newAssoc} onInput=${(e) => setNewAssoc(e.target.value)} />
          <button class="link" disabled=${!newAssoc.trim()} onClick=${() => { up({ associates: [...s.associates, { id: uid(), name: newAssoc.trim() }] }); setNewAssoc(''); }}>Ajouter</button></div>
      </div>
    </div>
    <${Section} label="Verrouillage" help="Les pièces datées jusqu'à cette date (incluse) ne sont plus modifiables. La clôture d'exercice la règle automatiquement ; vous pouvez aussi verrouiller après chaque déclaration de TVA.">
      <${DateField} label="Verrouillé jusqu'au" value=${s.lockDate || ''} onInput=${(v) => { if (!s.lockDate || v >= s.lockDate || confirm('Déverrouiller une période ? À éviter si des documents ont déjà été transmis.')) up({ lockDate: v }); }} />
    <//>`;
}

function BackupPage({ state, api }) {
  const data = useData(state);
  const { busy, ready, setReady, run } = useJob();
  const [restoreInput, pickRestore] = useFilePicker(async (file) => {
    try {
      const r = await api.restore(R.readBackup(await file.arrayBuffer()));
      toast(`Restauration : ${r.sales.length} vente(s), ${r.purchases.length} achat(s), ${r.operations.length} opération(s) ajoutés.`);
    } catch (e) { toast(e?.message || String(e)); }
  }, '.zip,application/zip');
  return html`
    <div class="action-list">
      <button class="btn block" onClick=${() => run(() => R.buildBackup(data, api.getAttachment), { backup: true })}>💾 Créer une sauvegarde</button>
      <button class="btn secondary block" onClick=${pickRestore}>↩️ Restaurer une sauvegarde</button>
    </div>
    <p class="note">Les données sont stockées dans cet iPhone uniquement. Une fois par mois, créez une sauvegarde et choisissez « Enregistrer dans Fichiers » → iCloud Drive. Pour travailler à plusieurs, une seule personne tient la comptabilité, ou transmettez-vous la sauvegarde (la restauration ajoute ce qui manque sans rien effacer).
      ${state.settings.lastBackup && html`<br/>Dernière sauvegarde : ${frDate(state.settings.lastBackup)}.`}</p>
    ${restoreInput}
    ${busy && html`<${Overlay} text="Préparation…" />`}
    ${ready && html`<${ShareReady} ready=${ready} onClose=${() => setReady(null)} onShared=${() => ready.backup && api.updateSettings({ lastBackup: E.today() })} />`}`;
}

function HelpPage() {
  const items = [
    ['HT, TVA, TTC', 'HT = prix hors taxe. TTC = ce que paie le client. La différence est la TVA, collectée pour l’État. En franchise, pas de TVA : HT = TTC.'],
    ['Exercice', 'Période de 12 mois (le premier peut être plus long) à la fin de laquelle on arrête les comptes.'],
    ['Encaissé / payé', 'Indiquez toujours la date réelle du paiement : c’est ce qui permet de suivre la trésorerie et de « rapprocher » avec la banque.'],
    ['Compte courant d’associé', 'Quand un associé avance de l’argent (apport ou achat payé avec sa carte perso), la société le lui doit. La société pourra le rembourser sans impôt.'],
    ['Amortissement', 'Un matériel durable de 500 € HT ou plus n’est pas une charge d’un coup : son coût est réparti sur sa durée d’utilisation. L’app le calcule.'],
    ['Stock', 'Les marchandises achetées mais pas encore vendues ne sont pas une perte : à la clôture, leur valeur (prix d’achat) est réintégrée.'],
    ['FEC', 'Fichier officiel de toutes les écritures, demandé par l’administration lors d’un contrôle (amende de 5 000 € s’il n’est pas fourni).'],
    ['Clôture', 'Fige l’exercice : plus aucune modification. Obligatoire pour garantir l’inaltérabilité de la comptabilité.'],
  ];
  const calendar = [
    ['Chaque mois / trimestre', 'Déclaration de TVA (régime réel normal).'],
    ['Juillet et décembre', 'Acomptes de TVA (régime simplifié).'],
    ['15 mars, 15 juin, 15 sept., 15 déc.', "Acomptes d'IS, seulement si l'IS de l'année précédente dépasse 3 000 €."],
    ['Début mai', 'Liasse fiscale, solde d’IS, CA12 (TVA simplifiée) pour une clôture au 31/12.'],
    ['Dans les 6 mois après la clôture', 'Approbation des comptes par les associés, puis dépôt au greffe.'],
    ['15 décembre', 'CFE (exonérée l’année de création).'],
  ];
  return html`
    <div class="banner warn">📨 <span><b>Facture électronique :</b> depuis le 1er septembre 2026, toute entreprise doit pouvoir <b>recevoir</b> ses factures fournisseurs via une plateforme agréée ; l'<b>émission</b> deviendra obligatoire pour les PME le 1er septembre 2027. Choisissez une plateforme agréée dès la création (souvent proposée par la banque ou le logiciel de facturation).</span></div>
    <div class="card"><div class="card-title"><span class="ico">📖</span>Lexique</div>${items.map(([k, v]) => html`<div class="help-item"><b>${k}</b><span>${v}</span></div>`)}</div>
    <div class="card"><div class="card-title"><span class="ico">📅</span>Calendrier des obligations</div>${calendar.map(([k, v]) => html`<div class="help-item"><b>${k}</b><span>${v}</span></div>`)}</div>
    <div class="card small"><b>Limites de l'application</b><br/>Elle tient une comptabilité complète (journal, grand livre, balance, FEC, TVA) pour une petite SAS. Elle ne fait pas : la paie et la DSN (si vous vous versez un salaire, utilisez un service de paie), la liasse fiscale, l'affectation du résultat, ni les factures électroniques. Faites relire la première clôture par un professionnel.</div>
    <p class="note" style="text-align:center">Compta SAS · version 1.0 · <a class="link" href="../">Ouvrir l'app micro-entreprise</a></p>`;
}

const PLUS_PAGES = {
  tva: ['TVA', '🧮', TVAPage], documents: ['Documents comptables', '🗂️', DocumentsPage], closing: ["Clôture de l'exercice", '📕', ClosingPage],
  settings: ['Réglages', '⚙️', SettingsPage], backup: ['Sauvegarde', '💾', BackupPage], help: ['Aide et obligations', '💡', HelpPage],
};

function PlusScreen({ page, setPage, ...props }) {
  if (page && PLUS_PAGES[page]) {
    const [title, , Comp] = PLUS_PAGES[page];
    return html`<div class="screen">
      <div class="header"><button class="link" style="font-size:17px" onClick=${() => setPage(null)}>‹ Plus</button></div>
      <h1 style="font-size:28px;margin:0 0 14px">${title}</h1>
      <${Comp} ...${props} />
    </div>`;
  }
  return html`<div class="screen">
    <div class="header"><h1>Plus</h1></div>
    <div class="list">${Object.entries(PLUS_PAGES).filter(([k]) => k !== 'tva' || props.state.settings.vatRegime !== 'franchise').map(([k, [title, ico]]) => html`
      <button class="item" onClick=${() => setPage(k)}><div class="emoji">${ico}</div><div class="main"><div class="t1">${title}</div></div><span class="muted">›</span></button>`)}</div>
  </div>`;
}

// ======================================================================
// Application
// ======================================================================

const ICONS = {
  home: html`<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 3.2 2.8 11h2.7v9h5v-6h3v6h5v-9h2.7z"/></svg>`,
  sales: html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M15.5 8.5a4 4 0 1 0 0 7M7 11h6M7 13.5h6" stroke-linecap="round"/></svg>`,
  purchases: html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4h2.5l2.2 10.5h10l2-7.5H6.4"/><circle cx="9.5" cy="19" r="1.4"/><circle cx="16.5" cy="19" r="1.4"/></svg>`,
  bank: html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 9.5 12 4l9 5.5H3zM5 10v7M9.5 10v7M14.5 10v7M19 10v7M3 20h18"/></svg>`,
  plus: html`<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>`,
};
const TABS = [['home', 'Accueil'], ['sales', 'Ventes'], ['purchases', 'Achats'], ['bank', 'Banque'], ['plus', 'Plus']];

function App() {
  const [state, api] = useStore();
  const [tab, setTabRaw] = useState(() => { try { return sessionStorage.getItem('sas-tab') || 'home'; } catch { return 'home'; } });
  const [page, setPage] = useState(null);
  const [form, setForm] = useState(null);
  const setTab = (t) => { setTabRaw(t); setPage(null); try { sessionStorage.setItem('sas-tab', t); } catch { } window.scrollTo(0, 0); };
  const openPlus = (p) => { setTabRaw('plus'); setPage(p); window.scrollTo(0, 0); };

  if (!state.loaded) return html`<div class="screen"><div class="empty"><div class="spinner"></div></div></div>`;
  if (state.error) return html`<div class="screen"><div class="card"><b>Impossible d'ouvrir les données.</b><p class="small muted">${state.error}</p></div></div>`;
  if (!E.isConfigured(state.settings)) return html`<${Setup} state=${state} api=${api} />`;

  const props = { state, api, openForm: setForm, setTab, openPlus };
  const close = () => setForm(null);
  return html`
    ${tab === 'home' && html`<${Dashboard} ...${props} />`}
    ${tab === 'sales' && html`<${SalesScreen} ...${props} />`}
    ${tab === 'purchases' && html`<${PurchasesScreen} ...${props} />`}
    ${tab === 'bank' && html`<${OperationsScreen} ...${props} />`}
    ${tab === 'plus' && html`<${PlusScreen} page=${page} setPage=${setPage} ...${props} />`}
    <nav class="tabbar">${TABS.map(([k, l]) => html`<button class=${tab === k ? 'active' : ''} onClick=${() => setTab(k)}>${ICONS[k]}<span>${l}</span></button>`)}</nav>
    ${form?.type === 'sale' && html`<${SaleForm} key=${form.entry?.id || 'new-sale'} entry=${form.entry} draft=${form.draft} state=${state} api=${api} onClose=${close} />`}
    ${form?.type === 'purchase' && html`<${PurchaseForm} key=${form.entry?.id || 'new-purchase'} entry=${form.entry} draft=${form.draft} state=${state} api=${api} onClose=${close} />`}
    ${form?.type === 'operation' && html`<${OperationForm} key=${form.entry?.id || form.opType} entry=${form.entry} type=${form.opType} state=${state} api=${api} onClose=${close} />`}`;
}

render(html`<${App} />`, document.getElementById('app'));
