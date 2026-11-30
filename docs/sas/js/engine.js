// Moteur comptable : transforme les saisies simples (ventes, achats, opérations)
// en écritures en partie double conformes au plan comptable général.
import { ACCOUNTS, accountLabel, SALE_KINDS, PURCHASE_KINDS, OPERATIONS } from './accounts.js';

export const round2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100 + 0;
const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => ymd(new Date());
export const toDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
export function addDays(s, n) { const d = toDate(s); d.setDate(d.getDate() + n); return ymd(d); }
export function addMonths(s, n) { const d = toDate(s); d.setMonth(d.getMonth() + n); return ymd(d); }
export const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / 86400000);
export const frDate = (s) => s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '';
const eurFmt = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
export const eur = (v) => eurFmt.format(v || 0);
export const eurPlain = (v) => eur(v).replace(/[  ]/g, ' ');
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
export const monthName = (m) => MONTHS[m - 1];
export const cap = (s) => s ? s[0].toUpperCase() + s.slice(1) : s;

// ---------------------------------------------------------------------------
// Réglages
// ---------------------------------------------------------------------------

export const DEFAULT_SETTINGS = {
  companyName: '', legalForm: 'SAS', siren: '', rcs: '', capital: '', address: '', vatNumber: '', ape: '', president: '',
  firstStart: '', firstEnd: '',
  vatRegime: 'franchise',       // 'franchise' | 'normal' | 'simplifie'
  vatPeriod: 'monthly',         // régime normal : 'monthly' | 'quarterly'
  vatOnDebits: false,           // option pour la TVA sur les débits (prestations)
  isReduced: true,              // taux réduit d'IS de 15 % (PME)
  associates: [],               // [{id, name}]
  lockDate: '',                 // écritures verrouillées jusqu'à cette date incluse
  closings: {},                 // { 'AAAA-MM-JJ' (fin d'exercice): { stock, is, closedAt } }
  lastBackup: null,
};

export function withDefaults(s) {
  const d = structuredClone(DEFAULT_SETTINGS);
  return s ? { ...d, ...s, associates: s.associates || [], closings: s.closings || {} } : d;
}

export const isConfigured = (s) => !!(s.firstStart && s.firstEnd);

// ---------------------------------------------------------------------------
// Exercices comptables
// ---------------------------------------------------------------------------

export function exercises(s, until = today()) {
  if (!isConfigured(s)) return [];
  const list = [{ start: s.firstStart, end: s.firstEnd }];
  while (list[list.length - 1].end < until && list.length < 50) {
    const prev = list[list.length - 1];
    const start = addDays(prev.end, 1);
    list.push({ start, end: addDays(addMonths(start, 12), -1) });
  }
  return list.map((e, i) => ({ ...e, index: i, key: e.end, label: exerciseLabel(e) }));
}

export function exerciseLabel(e) {
  return e.start.slice(0, 4) === e.end.slice(0, 4) && e.start.slice(5) === '01-01' && e.end.slice(5) === '12-31'
    ? `Exercice ${e.start.slice(0, 4)}` : `Exercice du ${frDate(e.start)} au ${frDate(e.end)}`;
}

export const inRange = (d, a, b) => !!d && d >= a && d <= b;   // bornes incluses
export function exerciseOf(s, date) { return exercises(s, date).find((e) => inRange(date, e.start, e.end)); }
export const isLocked = (s, date) => !!(s.lockDate && date && date <= s.lockDate);

// ---------------------------------------------------------------------------
// Tiers (comptes auxiliaires)
// ---------------------------------------------------------------------------

const slug = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 12) || 'DIVERS';
export const clientAux = (name) => 'C' + slug(name);
export const supplierAux = (name) => 'F' + slug(name);
export const assocAux = (name) => 'A' + slug(name);

const cashAccount = (method) => method === 'especes' ? '530000' : '512000';

// ---------------------------------------------------------------------------
// TVA
// ---------------------------------------------------------------------------

const hasVAT = (s) => s.vatRegime !== 'franchise';

/** Date à laquelle la TVA d'une vente devient due (exigibilité). */
export function saleVatDate(sale, s) {
  const k = SALE_KINDS[sale.kind] || SALE_KINDS.goods;
  if (!k.service || s.vatOnDebits) return sale.date;
  return sale.paymentDate || null;     // prestations : à l'encaissement
}

/** Date à laquelle la TVA d'un achat devient déductible. */
export function purchaseVatDate(p) {
  const k = PURCHASE_KINDS[p.kind] || PURCHASE_KINDS.other;
  return k.goods ? p.date : (p.paymentDate || null);
}

export function vatSummary(data, a, b) {
  const { sales, purchases, operations, settings: s } = data;
  const out = { byRate: {}, baseTotal: 0, collected: 0, deductible: 0, deductibleAssets: 0, installments: 0, sales: [], purchases: [] };
  if (!hasVAT(s)) return { ...out, net: 0 };
  for (const x of sales) {
    if (!inRange(saleVatDate(x, s), a, b)) continue;
    const r = String(x.vatRate ?? 0);
    out.byRate[r] ||= { base: 0, vat: 0 };
    out.byRate[r].base += x.ht; out.byRate[r].vat += x.vat;
    out.baseTotal += x.ht; out.collected += x.vat; out.sales.push(x);
  }
  for (const p of purchases) {
    if (!p.vat || !inRange(purchaseVatDate(p), a, b)) continue;
    if (PURCHASE_KINDS[p.kind]?.asset) out.deductibleAssets += p.vat; else out.deductible += p.vat;
    out.purchases.push(p);
  }
  for (const o of operations) if (o.type === 'vatInstallment' && inRange(o.date, a, b)) out.installments += o.amount;
  for (const k of Object.keys(out.byRate)) { out.byRate[k].base = round2(out.byRate[k].base); out.byRate[k].vat = round2(out.byRate[k].vat); }
  for (const k of ['baseTotal', 'collected', 'deductible', 'deductibleAssets', 'installments']) out[k] = round2(out[k]);
  out.net = round2(out.collected - out.deductible - out.deductibleAssets - out.installments);
  return out;
}

/** Crédit de TVA disponible (non encore imputé ni remboursé) avant une date. */
export function vatCreditBefore(data, date) {
  let c = 0;
  for (const o of data.operations) {
    if (o.date >= date) continue;
    if (o.type === 'vatDecl') c += (o.net < 0 ? -o.net : 0) - (o.creditUsed || 0);
    if (o.type === 'vatRefund') c -= o.amount;
  }
  return round2(Math.max(0, c));
}

/** Périodes de déclaration de TVA couvrant une date. */
export function vatPeriods(s, year) {
  if (s.vatRegime === 'franchise') return [];
  if (s.vatRegime === 'simplifie') {
    return exercises(s, `${year + 1}-12-31`).filter((e) => e.end.slice(0, 4) == year || e.start.slice(0, 4) == year)
      .map((e) => ({ start: e.start, end: e.end, label: `Déclaration annuelle (CA12) — ${e.label.toLowerCase()}` }));
  }
  const step = s.vatPeriod === 'quarterly' ? 3 : 1;
  const list = [];
  for (let m = 1; m <= 12; m += step) {
    const start = `${year}-${pad(m)}-01`;
    const end = addDays(addMonths(start, step), -1);
    list.push({ start, end, label: step === 3 ? `${Math.ceil(m / 3) === 1 ? '1er' : Math.ceil(m / 3) + 'e'} trimestre ${year}` : `${cap(monthName(m))} ${year}` });
  }
  return list;
}

// ---------------------------------------------------------------------------
// Amortissements
// ---------------------------------------------------------------------------

/** Dotation linéaire, au prorata du temps (base 360 jours), pour un exercice. */
export function depreciation(p, ex, s) {
  const k = PURCHASE_KINDS[p.kind];
  if (!k?.asset) return 0;
  const base = hasVAT(s) ? p.ht : p.ttc;
  const years = p.assetYears || k.years;
  const yearly = base / years;
  const startUse = p.date;
  const endUse = addDays(addMonths(startUse, years * 12), -1);
  const a = startUse > ex.start ? startUse : ex.start;
  const b = endUse < ex.end ? endUse : ex.end;
  if (a > b) return 0;
  const days = (d1, d2) => {   // jours selon la convention 30/360
    const [y1, m1, j1] = d1.split('-').map(Number), [y2, m2, j2] = d2.split('-').map(Number);
    return (y2 - y1) * 360 + (m2 - m1) * 30 + (Math.min(j2, 30) - Math.min(j1, 30)) + 1;
  };
  const before = startUse < ex.start ? Math.min(base, yearly * days(startUse, addDays(ex.start, -1)) / 360) : 0;
  return round2(Math.min(base - before, yearly * days(a, b) / 360));
}

// ---------------------------------------------------------------------------
// Impôt sur les sociétés
// ---------------------------------------------------------------------------

export function corporateTax(profit, ex, s) {
  if (profit <= 0) return 0;
  const months = Math.max(1, Math.round(daysBetween(ex.start, addDays(ex.end, 1)) / 30.4));
  const ceiling = s.isReduced ? 42500 * months / 12 : 0;
  const reduced = Math.min(profit, ceiling);
  return Math.round(reduced * 0.15 + (profit - reduced) * 0.25);
}

// ---------------------------------------------------------------------------
// Génération des écritures
// ---------------------------------------------------------------------------

export const JOURNALS = { AN: 'À-nouveaux', VT: 'Ventes', AC: 'Achats', BQ: 'Banque', OD: 'Opérations diverses' };
const JOURNAL_ORDER = { AN: 0, VT: 1, AC: 2, BQ: 3, OD: 4 };

const L = (account, debit, credit, aux, auxLib) => ({ account, debit: round2(debit || 0), credit: round2(credit || 0), aux: aux || '', auxLib: auxLib || '' });

function entry(journal, date, ref, lib, lines, src, created) {
  return { journal, date, ref: ref || '', refDate: date, lib, lines: lines.filter((l) => l.debit || l.credit), src, created: created || date };
}

const assocName = (s, id) => s.associates.find((a) => a.id === id)?.name || 'Associé';
const opAccount = (acc, o, s) => acc === 'ASSOC' ? L('455000', 0, 0, assocAux(assocName(s, o.assocId)), assocName(s, o.assocId)) : L(acc, 0, 0);

/** Écritures « courantes » d'un exercice (hors à-nouveaux), à partir des saisies. */
function currentEntries(data, ex) {
  const { sales, purchases, operations, settings: s } = data;
  const vat = hasVAT(s);
  const out = [];
  const created = (x) => (x.createdAt || '').slice(0, 10);

  for (const x of sales) {
    const k = SALE_KINDS[x.kind] || SALE_KINDS.goods;
    const ht = vat ? x.ht : x.ttc;
    const tva = vat ? x.vat : 0;
    if (inRange(x.date, ex.start, ex.end)) {
      out.push(entry('VT', x.date, x.invoiceNumber, `Facture ${x.invoiceNumber || ''} ${x.client}`.replace(/\s+/g, ' ').trim(), [
        L('411000', x.ttc, 0, clientAux(x.client), x.client),
        L(k.account, 0, ht),
        L('445710', 0, tva),
      ], { type: 'sale', id: x.id, part: 'invoice' }, created(x)));
    }
    if (x.paymentDate && inRange(x.paymentDate, ex.start, ex.end)) {
      out.push(entry('BQ', x.paymentDate, x.invoiceNumber, `Encaissement ${x.client}`, [
        L(cashAccount(x.method), x.ttc, 0),
        L('411000', 0, x.ttc, clientAux(x.client), x.client),
      ], { type: 'sale', id: x.id, part: 'payment' }, created(x)));
    }
  }

  for (const p of purchases) {
    const k = PURCHASE_KINDS[p.kind] || PURCHASE_KINDS.other;
    const ht = vat ? p.ht : p.ttc;
    const tva = vat ? p.vat : 0;
    if (inRange(p.date, ex.start, ex.end)) {
      out.push(entry('AC', p.date, p.invoiceNumber, `${p.supplier} — ${p.label || k.label}`, [
        L(k.account, ht, 0),
        L(k.asset ? '445620' : '445660', tva, 0),
        L('401000', 0, p.ttc, supplierAux(p.supplier), p.supplier),
      ], { type: 'purchase', id: p.id, part: 'invoice' }, created(p)));
    }
    if (p.paymentDate && inRange(p.paymentDate, ex.start, ex.end)) {
      const byAssoc = p.paidBy && p.paidBy !== 'company';
      out.push(entry(byAssoc ? 'OD' : 'BQ', p.paymentDate, p.invoiceNumber,
        byAssoc ? `Payé par ${assocName(s, p.paidBy)} (note de frais) — ${p.supplier}` : `Paiement ${p.supplier}`, [
          L('401000', p.ttc, 0, supplierAux(p.supplier), p.supplier),
          byAssoc ? L('455000', 0, p.ttc, assocAux(assocName(s, p.paidBy)), assocName(s, p.paidBy)) : L(cashAccount(p.method), 0, p.ttc),
        ], { type: 'purchase', id: p.id, part: 'payment' }, created(p)));
    }
  }

  for (const o of operations) {
    if (!inRange(o.date, ex.start, ex.end)) continue;
    if (o.type === 'vatDecl') {
      const lines = [L('445710', o.collected, 0), L('445660', 0, o.deductible), L('445620', 0, o.deductibleAssets), L('445810', 0, o.installments), L('445670', 0, o.creditUsed || 0)];
      if (o.net >= 0) lines.push(L('445510', 0, o.net)); else lines.push(L('445670', -o.net, 0));
      out.push(entry('OD', o.date, 'TVA', `Déclaration de TVA ${o.label || ''}`.trim(), lines, { type: 'operation', id: o.id }, created(o)));
      continue;
    }
    const def = OPERATIONS[o.type];
    if (!def) continue;
    const d = opAccount(def.debit, o, s), c = opAccount(def.credit, o, s);
    d.debit = round2(o.amount); c.credit = round2(o.amount);
    const touchesCash = ['512000', '530000'].includes(d.account) || ['512000', '530000'].includes(c.account);
    out.push(entry(touchesCash ? 'BQ' : 'OD', o.date, o.ref || '', o.label || def.label, [d, c], { type: 'operation', id: o.id }, created(o)));
  }

  // Écritures de clôture (inventaire)
  const closing = s.closings?.[ex.end];
  if (closing) {
    const prevEx = exercises(s, ex.end).find((e) => e.end === addDays(ex.start, -1));
    const prevStock = prevEx ? (s.closings?.[prevEx.end]?.stock || 0) : 0;
    if (prevStock) out.push(entry('OD', ex.end, 'INV', 'Annulation du stock initial', [L('603700', prevStock, 0), L('370000', 0, prevStock)], { type: 'closing' }, ex.end));
    if (closing.stock) out.push(entry('OD', ex.end, 'INV', 'Stock final de marchandises', [L('370000', closing.stock, 0), L('603700', 0, closing.stock)], { type: 'closing' }, ex.end));
    for (const p of purchases) {
      const dot = depreciation(p, ex, s);
      if (dot > 0) {
        const k = PURCHASE_KINDS[p.kind];
        out.push(entry('OD', ex.end, 'AMORT', `Amortissement ${p.label || k.label} (${p.supplier})`, [L('681120', dot, 0), L(k.amort, 0, dot)], { type: 'closing' }, ex.end));
      }
    }
    if (closing.is) out.push(entry('OD', ex.end, 'IS', "Impôt sur les sociétés de l'exercice", [L('695000', closing.is, 0), L('444000', 0, closing.is)], { type: 'closing' }, ex.end));
  }
  return out;
}

const memo = new WeakMap();

/** Toutes les écritures d'un exercice, à-nouveaux compris, numérotées et lettrées. */
export function ledger(data, ex) {
  let cache = memo.get(data);
  if (!cache) { cache = {}; memo.set(data, cache); }
  if (cache[ex.end]) return cache[ex.end];

  const s = data.settings;
  const all = [];
  const exs = exercises(s, ex.end);
  const prev = exs.find((e) => e.end === addDays(ex.start, -1));
  if (prev) {
    const bal = balances(ledger(data, prev).entries);
    const lines = [];
    let result = 0;
    for (const b of bal) {
      const cls = b.account[0];
      const solde = round2(b.debit - b.credit);
      if (cls === '6' || cls === '7') { result += solde; continue; }
      if (!solde) continue;
      lines.push(L(b.account, Math.max(0, solde), Math.max(0, -solde), b.aux, b.auxLib));
    }
    result = round2(result);   // > 0 : perte (charges > produits) ; < 0 : bénéfice
    if (result < 0) lines.push(L('120000', 0, -result)); else if (result > 0) lines.push(L('129000', result, 0));
    if (lines.length) all.push(entry('AN', ex.start, 'AN', 'Reprise des soldes (à-nouveaux)', lines, { type: 'opening' }, ex.start));
  }
  all.push(...currentEntries(data, ex));

  all.sort((a, b) => a.date.localeCompare(b.date) || JOURNAL_ORDER[a.journal] - JOURNAL_ORDER[b.journal] || a.created.localeCompare(b.created));
  all.forEach((e, i) => {
    e.num = String(i + 1).padStart(6, '0');
    e.validDate = e.created > e.date ? e.created : e.date;
  });

  // Lettrage des factures réglées dans l'exercice
  let n = 0;
  const code = (i) => { let c = ''; i++; while (i > 0) { const r = (i - 1) % 26; c = String.fromCharCode(65 + r) + c; i = Math.floor((i - 1) / 26); } return c.padStart(3, 'A'); };
  const byId = {};
  for (const e of all) if (e.src?.id && (e.src.type === 'sale' || e.src.type === 'purchase')) (byId[e.src.id] ||= {})[e.src.part] = e;
  for (const pair of Object.values(byId)) {
    if (!pair.invoice || !pair.payment) continue;
    const letter = code(n++);
    for (const e of [pair.invoice, pair.payment]) {
      for (const l of e.lines) if (l.account === '411000' || l.account === '401000') { l.letter = letter; l.letterDate = pair.payment.date; }
    }
  }
  const result = { ex, entries: all };
  cache[ex.end] = result;
  return result;
}

/** Soldes par compte (et compte auxiliaire). */
export function balances(entries, { byAux = true, until } = {}) {
  const map = new Map();
  for (const e of entries) {
    if (until && e.date > until) continue;
    for (const l of e.lines) {
      const key = l.account + '|' + (byAux ? l.aux : '');
      const b = map.get(key) || { account: l.account, aux: byAux ? l.aux : '', auxLib: byAux ? l.auxLib : '', debit: 0, credit: 0 };
      b.debit += l.debit; b.credit += l.credit;
      map.set(key, b);
    }
  }
  return [...map.values()].map((b) => ({ ...b, debit: round2(b.debit), credit: round2(b.credit), solde: round2(b.debit - b.credit) }))
    .sort((a, b) => a.account.localeCompare(b.account) || a.aux.localeCompare(b.aux));
}

const sumAcc = (bal, pred) => round2(bal.filter((b) => pred(b.account)).reduce((a, b) => a + b.solde, 0));
const starts = (...p) => (acc) => p.some((x) => acc.startsWith(x));

// ---------------------------------------------------------------------------
// États financiers (simplifiés)
// ---------------------------------------------------------------------------

export function incomeStatement(entries) {
  const bal = balances(entries, { byAux: false }).filter((b) => b.account[0] === '6' || b.account[0] === '7');
  const prod = (p) => -sumAcc(bal, starts(...p));
  const chg = (p) => sumAcc(bal, starts(...p));
  const r = {
    ventesMarchandises: prod(['707']),
    production: prod(['706', '708']),
    autresProduits: prod(['75', '76', '77', '78', '79']),
    achatsMarchandises: chg(['607']),
    variationStock: chg(['6037']),
    achatsMatieres: chg(['601', '602']),
    chargesExternes: chg(['604', '605', '606', '61', '62']),
    impotsTaxes: chg(['63']),
    salaires: chg(['641', '644']),
    chargesSociales: chg(['645', '646']),
    dotations: chg(['681']),
    chargesFinancieres: chg(['66']),
    chargesExceptionnelles: chg(['67']),
    autresCharges: chg(['65']),
    impot: chg(['695']),
  };
  r.produits = round2(r.ventesMarchandises + r.production + r.autresProduits);
  r.charges = round2(r.achatsMarchandises + r.variationStock + r.achatsMatieres + r.chargesExternes + r.impotsTaxes + r.salaires + r.chargesSociales + r.dotations + r.chargesFinancieres + r.chargesExceptionnelles + r.autresCharges);
  r.resultatAvantImpot = round2(r.produits - r.charges);
  r.resultat = round2(r.resultatAvantImpot - r.impot);
  r.ca = round2(r.ventesMarchandises + r.production);
  return r;
}

export function balanceSheet(entries) {
  const bal = balances(entries);
  const debitOnly = (pred) => round2(bal.filter((b) => pred(b.account) && b.solde > 0).reduce((a, b) => a + b.solde, 0));
  const creditOnly = (pred) => round2(bal.filter((b) => pred(b.account) && b.solde < 0).reduce((a, b) => a - b.solde, 0));
  const income = incomeStatement(entries);
  const r = {
    immobilisationsBrutes: sumAcc(bal, starts('20', '21', '22', '23', '26', '27')),
    amortissements: -sumAcc(bal, starts('28')),
    stocks: sumAcc(bal, starts('3')),
    creancesClients: debitOnly(starts('411')),
    autresCreances: debitOnly(starts('44', '42', '43', '455', '46', '40')),
    tresorerie: debitOnly(starts('5')),
    capital: -sumAcc(bal, starts('101', '108')),
    reserves: -sumAcc(bal, starts('104', '105', '106', '11', '12')),
    resultat: income.resultat,
    emprunts: -sumAcc(bal, starts('16')),
    dettesFournisseurs: creditOnly(starts('401')),
    dettesFiscalesSociales: creditOnly(starts('42', '43', '44')),
    comptesCourants: creditOnly(starts('455')),
    autresDettes: creditOnly(starts('46', '411')),
    decouvert: creditOnly(starts('5')),
  };
  r.immobilisationsNettes = round2(r.immobilisationsBrutes - r.amortissements);
  r.actif = round2(r.immobilisationsNettes + r.stocks + r.creancesClients + r.autresCreances + r.tresorerie);
  r.capitauxPropres = round2(r.capital + r.reserves + r.resultat);
  r.dettes = round2(r.emprunts + r.dettesFournisseurs + r.dettesFiscalesSociales + r.comptesCourants + r.autresDettes + r.decouvert);
  r.passif = round2(r.capitauxPropres + r.dettes);
  return r;
}

// ---------------------------------------------------------------------------
// Estimations pour le tableau de bord (avant clôture)
// ---------------------------------------------------------------------------

export function estimate(data, ex) {
  const s = data.settings;
  const { entries } = ledger(data, ex);
  const inc = incomeStatement(entries);
  const closed = !!s.closings?.[ex.end];
  const depr = closed ? 0 : round2(data.purchases.reduce((a, p) => a + depreciation(p, ex, s), 0));
  const before = round2(inc.resultatAvantImpot - depr);
  const is = closed ? inc.impot : corporateTax(before, ex, s);
  return { ...inc, depreciationEstimate: depr, resultatAvantImpotEstime: before, isEstime: is, resultatNetEstime: round2(before - is), closed };
}

export function cashBalance(data, date = today()) {
  const ex = exerciseOf(data.settings, date) || exercises(data.settings).slice(-1)[0];
  if (!ex) return { bank: 0, cash: 0 };
  const bal = balances(ledger(data, ex).entries, { byAux: false, until: date });
  return { bank: sumAcc(bal, starts('512')), cash: sumAcc(bal, starts('53')) };
}

export function associateBalances(data, ex) {
  const bal = balances(ledger(data, ex).entries).filter((b) => b.account === '455000');
  return bal.map((b) => ({ name: b.auxLib, amount: -b.solde }));
}

// ---------------------------------------------------------------------------
// Fichier des écritures comptables (FEC)
// ---------------------------------------------------------------------------

const FEC_FIELDS = ['JournalCode', 'JournalLib', 'EcritureNum', 'EcritureDate', 'CompteNum', 'CompteLib', 'CompAuxNum', 'CompAuxLib',
  'PieceRef', 'PieceDate', 'EcritureLib', 'Debit', 'Credit', 'EcritureLet', 'DateLet', 'ValidDate', 'Montantdevise', 'Idevise'];

const fecDate = (d) => d ? d.replace(/-/g, '') : '';
const fecAmount = (v) => (v || 0).toFixed(2).replace('.', ',');
const fecText = (s) => String(s ?? '').replace(/[\t\r\n|]+/g, ' ').trim();

/** Encodage ISO 8859-15 (latin-9), accepté par l'administration. */
export function latin9(str) {
  const special = { '€': 0xA4, 'Š': 0xA6, 'š': 0xA8, 'Ž': 0xB4, 'ž': 0xB8, 'Œ': 0xBC, 'œ': 0xBD, 'Ÿ': 0xBE };
  const replaced = new Set([0xA4, 0xA6, 0xA8, 0xB4, 0xB8, 0xBC, 0xBD, 0xBE]);
  const typo = { '’': "'", '‘': "'", '“': '"', '”': '"', '–': '-', '—': '-', '…': '...', ' ': ' ', ' ': ' ' };
  const out = new Uint8Array(str.length);
  let i = 0;
  for (const chRaw of str) {
    const ch = typo[chRaw] ?? chRaw;
    for (const c of ch) {
      const code = c.codePointAt(0);
      if (special[c] != null) out[i++] = special[c];
      else if (code < 256 && !replaced.has(code)) out[i++] = code;
      else out[i++] = 0x3F; // ?
    }
  }
  return out.slice(0, i);
}

export function fec(data, ex) {
  const { entries } = ledger(data, ex);
  const rows = [FEC_FIELDS.join('\t')];
  for (const e of entries) {
    for (const l of e.lines) {
      rows.push([
        e.journal, JOURNALS[e.journal], e.num, fecDate(e.date), l.account, fecText(accountLabel(l.account)),
        fecText(l.aux), fecText(l.auxLib), fecText(e.ref || e.num), fecDate(e.refDate || e.date), fecText(e.lib),
        fecAmount(l.debit), fecAmount(l.credit), l.letter || '', l.letter ? fecDate(l.letterDate) : '', fecDate(e.validDate), '', '',
      ].join('\t'));
    }
  }
  const text = rows.join('\r\n') + '\r\n';
  const siren = (data.settings.siren || '').replace(/\D/g, '') || '000000000';
  return { blob: new Blob([latin9(text)], { type: 'text/plain' }), name: `${siren}FEC${fecDate(ex.end)}.txt`, lines: rows.length - 1 };
}

/** Contrôles de cohérence (affichés avant export). */
export function checks(data, ex) {
  const { entries } = ledger(data, ex);
  const issues = [];
  let d = 0, c = 0;
  for (const e of entries) {
    const ed = round2(e.lines.reduce((a, l) => a + l.debit, 0)), ec = round2(e.lines.reduce((a, l) => a + l.credit, 0));
    if (ed !== ec) issues.push(`Écriture ${e.num} déséquilibrée (${eurPlain(ed)} / ${eurPlain(ec)})`);
    d += ed; c += ec;
  }
  if (round2(d) !== round2(c)) issues.push('Le total des débits ne correspond pas au total des crédits.');
  const bs = balanceSheet(entries);
  if (Math.abs(bs.actif - bs.passif) > 0.05) issues.push(`Bilan déséquilibré : actif ${eurPlain(bs.actif)}, passif ${eurPlain(bs.passif)}.`);
  const s = data.settings;
  if (!s.siren) issues.push('SIREN non renseigné (Réglages) : il est nécessaire pour nommer le fichier FEC.');
  const noProof = [...data.sales.filter((x) => inRange(x.date, ex.start, ex.end)), ...data.purchases.filter((x) => inRange(x.date, ex.start, ex.end))].filter((x) => !x.attachmentId).length;
  const warnings = [];
  if (noProof) warnings.push(`${noProof} facture(s) sans justificatif joint.`);
  const unpaidS = data.sales.filter((x) => !x.paymentDate && x.date <= ex.end).length;
  const unpaidP = data.purchases.filter((x) => !x.paymentDate && x.date <= ex.end).length;
  if (unpaidS) warnings.push(`${unpaidS} facture(s) client non encaissée(s) : vérifiez qu'elles sont bien impayées.`);
  if (unpaidP) warnings.push(`${unpaidP} facture(s) fournisseur non réglée(s) : vérifiez qu'elles sont bien impayées.`);
  return { issues, warnings, totals: { debit: round2(d), credit: round2(c), entries: entries.length } };
}

export { ACCOUNTS, accountLabel };
