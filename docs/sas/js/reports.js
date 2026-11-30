// Documents comptables de la SAS : Excel, PDF, FEC, dossier complet, sauvegarde.
import { workbook, zip, unzip, loadPdfLib, P, sanitize } from '../../js/export.js';
import * as E from './engine.js';
import { SALE_KINDS, PURCHASE_KINDS, OPERATIONS, METHODS, accountLabel } from './accounts.js';

const H = (v) => ({ t: 'h', v }), B = (v) => ({ t: 'b', v });
const M = (v) => ({ m: v || 0 }), D = (d) => ({ d });
const stem = (s, ex) => `${s.companyName ? sanitize(s.companyName) : 'SAS'}_${ex.start.slice(0, 4)}${ex.start.slice(0, 4) !== ex.end.slice(0, 4) ? '-' + ex.end.slice(0, 4) : ''}`;
const inEx = (d, ex) => E.inRange(d, ex.start, ex.end);

function incomeRows(r) {
  return [
    ['Ventes de marchandises', r.ventesMarchandises], ['Production vendue (services, annexes)', r.production],
    ['Autres produits', r.autresProduits], ['TOTAL PRODUITS', r.produits, true],
    ['Achats de marchandises', r.achatsMarchandises], ['Variation de stock de marchandises', r.variationStock],
    ['Achats de matières premières', r.achatsMatieres], ['Autres achats et charges externes', r.chargesExternes],
    ['Impôts et taxes', r.impotsTaxes], ['Salaires et traitements', r.salaires], ['Charges sociales', r.chargesSociales],
    ['Dotations aux amortissements', r.dotations], ['Autres charges', r.autresCharges], ['Charges financières', r.chargesFinancieres],
    ['Charges exceptionnelles', r.chargesExceptionnelles], ['TOTAL CHARGES', r.charges, true],
    ['RÉSULTAT AVANT IMPÔT', r.resultatAvantImpot, true], ['Impôt sur les sociétés', r.impot], ['RÉSULTAT NET', r.resultat, true],
  ];
}

function balanceRows(b) {
  return {
    actif: [
      ['Immobilisations (valeur brute)', b.immobilisationsBrutes], ['Amortissements', -b.amortissements], ['Immobilisations nettes', b.immobilisationsNettes, true],
      ['Stocks de marchandises', b.stocks], ['Créances clients', b.creancesClients], ['Autres créances (TVA, État…)', b.autresCreances],
      ['Trésorerie (banque, caisse)', b.tresorerie], ['TOTAL ACTIF', b.actif, true],
    ],
    passif: [
      ['Capital social', b.capital], ['Réserves et report à nouveau', b.reserves], ["Résultat de l'exercice", b.resultat], ['Capitaux propres', b.capitauxPropres, true],
      ['Emprunts', b.emprunts], ['Dettes fournisseurs', b.dettesFournisseurs], ['Dettes fiscales et sociales', b.dettesFiscalesSociales],
      ['Comptes courants d’associés', b.comptesCourants], ['Autres dettes', b.autresDettes], ['Découvert bancaire', b.decouvert], ['TOTAL PASSIF', b.passif, true],
    ],
  };
}

function grandLivre(entries) {
  const byAcc = {};
  for (const e of entries) for (const l of e.lines) (byAcc[l.account] ||= []).push({ e, l });
  return Object.keys(byAcc).sort().map((acc) => {
    let solde = 0;
    const rows = byAcc[acc].map(({ e, l }) => { solde = E.round2(solde + l.debit - l.credit); return { e, l, solde }; });
    return { acc, rows, debit: E.round2(rows.reduce((a, r) => a + r.l.debit, 0)), credit: E.round2(rows.reduce((a, r) => a + r.l.credit, 0)), solde };
  });
}

// ---------------------------------------------------------------------------
// Excel
// ---------------------------------------------------------------------------

export function buildXLSX(data, ex) {
  const s = data.settings;
  const { entries } = E.ledger(data, ex);
  const inc = E.incomeStatement(entries);
  const bs = balanceRows(E.balanceSheet(entries));

  const synth = [
    [B(`${s.companyName || 'Société'} — ${ex.label}`)],
    ['Forme', s.legalForm], ['SIREN', s.siren], ['RCS', s.rcs], ['Capital', s.capital], ['Adresse', s.address], ['N° TVA', s.vatNumber],
    ['Régime de TVA', { franchise: 'Franchise en base', normal: 'Réel normal', simplifie: 'Réel simplifié' }[s.vatRegime]],
    ['Exercice', `du ${E.frDate(ex.start)} au ${E.frDate(ex.end)}`], ['Clôturé', s.closings?.[ex.end] ? 'Oui' : 'Non (chiffres provisoires)'], ['Édité le', D(E.today())], [],
    [H('Compte de résultat'), H('Montant')], ...incomeRows(inc).map(([k, v, b]) => [b ? B(k) : k, b ? { bm: v } : M(v)]), [],
    [H('Bilan — Actif'), H('Montant')], ...bs.actif.map(([k, v, b]) => [b ? B(k) : k, b ? { bm: v } : M(v)]), [],
    [H('Bilan — Passif'), H('Montant')], ...bs.passif.map(([k, v, b]) => [b ? B(k) : k, b ? { bm: v } : M(v)]), [],
    ['États simplifiés établis à partir des écritures. Les comptes annuels officiels (liasse fiscale) restent à établir.'],
  ];

  const journal = [[H('Journal'), H('N°'), H('Date'), H('Compte'), H('Libellé compte'), H('Tiers'), H('Pièce'), H('Libellé'), H('Débit'), H('Crédit'), H('Lettrage')]];
  for (const e of entries) for (const l of e.lines) {
    journal.push([e.journal, e.num, D(e.date), l.account, accountLabel(l.account), l.auxLib, e.ref, e.lib, M(l.debit), M(l.credit), l.letter || '']);
  }
  const jl = journal.length;
  journal.push([B('TOTAL'), null, null, null, null, null, null, null, { sum: [8, 2, jl], v: entries.reduce((a, e) => a + e.lines.reduce((x, l) => x + l.debit, 0), 0) }, { sum: [9, 2, jl], v: entries.reduce((a, e) => a + e.lines.reduce((x, l) => x + l.credit, 0), 0) }]);

  const gl = [[H('Compte'), H('Date'), H('Journal'), H('N°'), H('Tiers'), H('Libellé'), H('Débit'), H('Crédit'), H('Solde')]];
  for (const g of grandLivre(entries)) {
    gl.push([B(`${g.acc} — ${accountLabel(g.acc)}`)]);
    for (const r of g.rows) gl.push([g.acc, D(r.e.date), r.e.journal, r.e.num, r.l.auxLib, r.e.lib, M(r.l.debit), M(r.l.credit), M(r.solde)]);
    gl.push([B(`Total ${g.acc}`), null, null, null, null, null, { bm: g.debit }, { bm: g.credit }, { bm: g.solde }]);
  }

  const bal = [[H('Compte'), H('Libellé'), H('Total débit'), H('Total crédit'), H('Solde débiteur'), H('Solde créditeur')]];
  const balList = E.balances(entries, { byAux: false });
  const tot = (f) => E.round2(balList.reduce((a, b) => a + f(b), 0));
  for (const b of balList) bal.push([b.account, accountLabel(b.account), M(b.debit), M(b.credit), M(Math.max(0, b.solde)), M(Math.max(0, -b.solde))]);
  const bl = bal.length;
  bal.push([B('TOTAL'), null, { sum: [2, 2, bl], v: tot((b) => b.debit) }, { sum: [3, 2, bl], v: tot((b) => b.credit) }, { sum: [4, 2, bl], v: tot((b) => Math.max(0, b.solde)) }, { sum: [5, 2, bl], v: tot((b) => Math.max(0, -b.solde)) }]);

  const ventes = [[H('Date facture'), H('N° facture'), H('Client'), H('Nature'), H('Catégorie'), H('HT'), H('Taux TVA'), H('TVA'), H('TTC'), H('Encaissée le'), H('Mode')]];
  for (const x of data.sales.filter((x) => inEx(x.date, ex)).sort((a, b) => a.date.localeCompare(b.date))) {
    ventes.push([D(x.date), x.invoiceNumber, x.client, x.label, SALE_KINDS[x.kind]?.label, M(x.ht), `${x.vatRate ?? 0} %`, M(x.vat), M(x.ttc), x.paymentDate ? D(x.paymentDate) : 'non encaissée', METHODS[x.method] || '']);
  }
  const achats = [[H('Date facture'), H('N° pièce'), H('Fournisseur'), H('Nature'), H('Catégorie'), H('HT'), H('TVA'), H('TTC'), H('Payée le'), H('Payée par')]];
  for (const p of data.purchases.filter((x) => inEx(x.date, ex)).sort((a, b) => a.date.localeCompare(b.date))) {
    achats.push([D(p.date), p.invoiceNumber, p.supplier, p.label, PURCHASE_KINDS[p.kind]?.label, M(p.ht), M(p.vat), M(p.ttc), p.paymentDate ? D(p.paymentDate) : 'non payée',
      !p.paidBy || p.paidBy === 'company' ? 'Société' : (s.associates.find((a) => a.id === p.paidBy)?.name || 'Associé')]);
  }
  const ops = [[H('Date'), H('Opération'), H('Libellé'), H('Montant')]];
  for (const o of data.operations.filter((x) => inEx(x.date, ex)).sort((a, b) => a.date.localeCompare(b.date))) {
    ops.push([D(o.date), o.type === 'vatDecl' ? 'Déclaration de TVA' : OPERATIONS[o.type]?.label, o.label || '', M(o.type === 'vatDecl' ? o.net : o.amount)]);
  }

  const tva = [[H('Mois'), H('Base HT exigible'), H('TVA collectée'), H('TVA déductible'), H('TVA sur immobilisations'), H('Acomptes'), H('Solde')]];
  if (s.vatRegime !== 'franchise') {
    for (let d = ex.start.slice(0, 8) + '01'; d <= ex.end; d = E.addMonths(d, 1)) {
      const a = d < ex.start ? ex.start : d, b0 = E.addDays(E.addMonths(d, 1), -1), b = b0 > ex.end ? ex.end : b0;
      const v = E.vatSummary(data, a, b);
      tva.push([`${E.cap(E.monthName(Number(d.slice(5, 7))))} ${d.slice(0, 4)}`, M(v.baseTotal), M(v.collected), M(v.deductible), M(v.deductibleAssets), M(v.installments), M(v.net)]);
    }
  }

  const sheets = [
    { name: 'Synthèse', widths: [44, 22], rows: synth, freeze: false },
    { name: 'Journal', widths: [8, 9, 12, 10, 34, 20, 14, 40, 12, 12, 9], rows: journal },
    { name: 'Grand livre', widths: [10, 12, 8, 9, 20, 40, 12, 12, 12], rows: gl },
    { name: 'Balance', widths: [10, 44, 14, 14, 14, 14], rows: bal },
    { name: 'Ventes', widths: [12, 12, 24, 30, 22, 12, 9, 11, 12, 13, 16], rows: ventes },
    { name: 'Achats', widths: [12, 12, 24, 30, 30, 12, 11, 12, 13, 14], rows: achats },
    { name: 'Opérations', widths: [12, 36, 36, 14], rows: ops },
  ];
  if (s.vatRegime !== 'franchise') sheets.push({ name: 'TVA', widths: [16, 16, 14, 14, 18, 12, 12], rows: tva });
  return { blob: workbook(sheets), name: `Comptabilite_${stem(s, ex)}.xlsx` };
}

// ---------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------

export async function buildPDF(data, ex) {
  await loadPdfLib();
  const { jsPDF } = window.jspdf;
  const s = data.settings;
  const { entries } = E.ledger(data, ex);
  const inc = E.incomeStatement(entries);
  const bs = balanceRows(E.balanceSheet(entries));
  const closed = !!s.closings?.[ex.end];
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const Mg = 36;
  let y = Mg + 10;
  const section = (t, landscape) => {
    doc.addPage('a4', landscape ? 'landscape' : 'portrait'); y = Mg + 10;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.setTextColor(0); doc.text(P(t), Mg, y); y += 10;
  };
  const table = (head, body, opts = {}) => {
    doc.autoTable({ startY: y, head: head ? [head.map(P)] : undefined, body: body.map((r) => r.map((c) => typeof c === 'object' && c ? { ...c, content: P(c.content) } : P(c))),
      margin: { left: Mg, right: Mg, bottom: 40 }, styles: { fontSize: 8, cellPadding: 3, overflow: 'ellipsize' },
      headStyles: { fillColor: [222, 232, 228], textColor: 20, fontStyle: 'bold' }, alternateRowStyles: { fillColor: [249, 249, 249] }, ...opts });
    y = doc.lastAutoTable.finalY + 16;
  };
  const amountRows = (rows) => rows.map(([k, v, b]) => b ? [{ content: k, styles: { fontStyle: 'bold' } }, { content: E.eurPlain(v), styles: { fontStyle: 'bold', halign: 'right' } }] : [k, { content: E.eurPlain(v), styles: { halign: 'right' } }]);

  // Page de garde
  doc.setFont('helvetica', 'bold'); doc.setFontSize(22); doc.text(P(s.companyName || 'Société'), Mg, 110);
  doc.setFontSize(15); doc.text(P(`Documents comptables — ${ex.label}`), Mg, 136);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10.5); doc.setTextColor(70);
  const id = [`${s.legalForm || 'SAS'}${s.capital ? ` au capital de ${s.capital} €` : ''}`, s.address, s.siren && `SIREN ${s.siren}${s.rcs ? ` — RCS ${s.rcs}` : ''}`,
    s.vatNumber && `TVA intracommunautaire ${s.vatNumber}`, s.president && `Président(e) : ${s.president}`,
    `Régime de TVA : ${{ franchise: 'franchise en base (TVA non applicable, art. 293 B du CGI)', normal: 'réel normal', simplifie: 'réel simplifié' }[s.vatRegime]}`,
    `Exercice du ${E.frDate(ex.start)} au ${E.frDate(ex.end)} — ${closed ? 'clôturé' : 'NON CLÔTURÉ (chiffres provisoires)'}`].filter(Boolean);
  let yy = 170;
  for (const line of id) for (const part of String(line).split('\n')) { doc.text(P(part), Mg, yy); yy += 15; }
  yy += 20; doc.setTextColor(0); doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text('Contenu', Mg, yy); yy += 16;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
  for (const t of ['1. Compte de résultat', '2. Bilan simplifié', '3. Balance des comptes', '4. Registre des ventes', '5. Registre des achats', '6. Journal général']) { doc.text(t, Mg + 10, yy); yy += 14; }
  doc.setFontSize(8.5); doc.setTextColor(110);
  doc.text(P('États établis à partir des écritures comptables tenues dans l’application Compta SAS. Ils ne remplacent pas les comptes annuels'), Mg, 780);
  doc.text(P('officiels ni la liasse fiscale. Le fichier des écritures comptables (FEC) est fourni séparément.'), Mg, 792);

  section('1. Compte de résultat');
  table(['Poste', 'Montant'], amountRows(incomeRows(inc)), { columnStyles: { 1: { halign: 'right' } }, tableWidth: 420 });
  section('2. Bilan simplifié');
  table(['Actif', 'Montant'], amountRows(bs.actif), { tableWidth: 420 });
  table(['Passif', 'Montant'], amountRows(bs.passif), { tableWidth: 420 });

  section('3. Balance des comptes');
  const bal = E.balances(entries, { byAux: false });
  table(['Compte', 'Libellé', 'Débit', 'Crédit', 'Solde D', 'Solde C'],
    [...bal.map((b) => [b.account, accountLabel(b.account), E.eurPlain(b.debit), E.eurPlain(b.credit), b.solde > 0 ? E.eurPlain(b.solde) : '', b.solde < 0 ? E.eurPlain(-b.solde) : '']),
      [{ content: 'TOTAL', styles: { fontStyle: 'bold' } }, '', E.eurPlain(bal.reduce((a, b) => a + b.debit, 0)), E.eurPlain(bal.reduce((a, b) => a + b.credit, 0)), '', '']],
    { columnStyles: { 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' } } });

  section('4. Registre des ventes', true);
  const vs = data.sales.filter((x) => inEx(x.date, ex)).sort((a, b) => a.date.localeCompare(b.date));
  table(['Date', 'N° facture', 'Client', 'Nature', 'HT', 'TVA', 'TTC', 'Encaissée le', 'Justif.'],
    vs.map((x) => [E.frDate(x.date), x.invoiceNumber, x.client, x.label, E.eurPlain(x.ht), E.eurPlain(x.vat), E.eurPlain(x.ttc), x.paymentDate ? E.frDate(x.paymentDate) : 'non encaissée', x.attachmentId ? 'oui' : '—']),
    { columnStyles: { 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' } }, foot: [['TOTAL', '', '', '', E.eurPlain(vs.reduce((a, x) => a + x.ht, 0)), E.eurPlain(vs.reduce((a, x) => a + x.vat, 0)), E.eurPlain(vs.reduce((a, x) => a + x.ttc, 0)), '', '']].map((r) => r.map(P)), footStyles: { fillColor: [240, 240, 240], textColor: 20 } });

  section('5. Registre des achats', true);
  const ps = data.purchases.filter((x) => inEx(x.date, ex)).sort((a, b) => a.date.localeCompare(b.date));
  table(['Date', 'N° pièce', 'Fournisseur', 'Nature', 'Catégorie', 'HT', 'TVA', 'TTC', 'Payée le', 'Justif.'],
    ps.map((p) => [E.frDate(p.date), p.invoiceNumber, p.supplier, p.label, PURCHASE_KINDS[p.kind]?.label, E.eurPlain(p.ht), E.eurPlain(p.vat), E.eurPlain(p.ttc), p.paymentDate ? E.frDate(p.paymentDate) : 'non payée', p.attachmentId ? 'oui' : '—']),
    { columnStyles: { 5: { halign: 'right' }, 6: { halign: 'right' }, 7: { halign: 'right' } }, foot: [['TOTAL', '', '', '', '', E.eurPlain(ps.reduce((a, x) => a + x.ht, 0)), E.eurPlain(ps.reduce((a, x) => a + x.vat, 0)), E.eurPlain(ps.reduce((a, x) => a + x.ttc, 0)), '', '']].map((r) => r.map(P)), footStyles: { fillColor: [240, 240, 240], textColor: 20 } });

  section('6. Journal général', true);
  const jrows = [];
  for (const e of entries) for (const l of e.lines) jrows.push([e.journal, e.num, E.frDate(e.date), l.account, l.auxLib || accountLabel(l.account), e.lib, l.debit ? E.eurPlain(l.debit) : '', l.credit ? E.eurPlain(l.credit) : '']);
  table(['Jnl', 'N°', 'Date', 'Compte', 'Compte / tiers', 'Libellé', 'Débit', 'Crédit'], jrows, { columnStyles: { 6: { halign: 'right' }, 7: { halign: 'right' } } });

  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i); doc.setFontSize(7.5); doc.setTextColor(130);
    doc.text(P(`${s.companyName || 'Société'} — ${ex.label} — édité le ${E.frDate(E.today())} — page ${i}/${n}`), Mg, doc.internal.pageSize.getHeight() - 18);
  }
  return { blob: doc.output('blob'), name: `Comptabilite_${stem(s, ex)}.pdf` };
}

// ---------------------------------------------------------------------------
// Dossier complet
// ---------------------------------------------------------------------------

export async function buildDossier(data, ex, getAttachment) {
  const s = data.settings;
  const f = E.fec(data, ex);
  const x = buildXLSX(data, ex);
  const p = await buildPDF(data, ex);
  const files = [
    { name: f.name, data: await f.blob.arrayBuffer() },
    { name: x.name, data: await x.blob.arrayBuffer() },
    { name: p.name, data: await p.blob.arrayBuffer() },
  ];
  const used = new Set();
  const add = async (id, type, folder, date, party, ref) => {
    if (!id) return;
    const a = await getAttachment(id);
    if (!a) return;
    const ext = (type || a.type) === 'application/pdf' ? 'pdf' : 'jpg';
    const base = `Justificatifs/${folder}/${date}_${sanitize(party)}${ref ? '_' + sanitize(ref) : ''}`;
    let name = `${base}.${ext}`, n = 2;
    while (used.has(name)) name = `${base}_${n++}.${ext}`;
    used.add(name);
    files.push({ name, data: a.data });
  };
  for (const v of data.sales.filter((v) => inEx(v.date, ex))) await add(v.attachmentId, v.attachmentType, 'Ventes', v.date, v.client, v.invoiceNumber);
  for (const a of data.purchases.filter((a) => inEx(a.date, ex))) await add(a.attachmentId, a.attachmentType, 'Achats', a.date, a.supplier, a.invoiceNumber);
  for (const o of data.operations.filter((o) => inEx(o.date, ex))) await add(o.attachmentId, o.attachmentType, 'Operations', o.date, o.label || OPERATIONS[o.type]?.label || 'operation', '');
  const readme = [
    `${s.companyName || 'Société'} — ${ex.label}`, '',
    `${f.name}`, '  Fichier des écritures comptables (FEC), format texte tabulé, encodage ISO 8859-15.',
    '  À remettre à l’administration fiscale en cas de contrôle, ou à importer dans le logiciel du comptable.', '',
    `${x.name}`, '  Synthèse (compte de résultat, bilan simplifié), journal, grand livre, balance, registres des ventes et achats, TVA.', '',
    `${p.name}`, '  Les mêmes documents, au format PDF, pour lecture et archivage.', '',
    'Justificatifs/', '  Factures et pièces jointes, classées par type et renommées par date.', '',
    s.closings?.[ex.end] ? 'Exercice clôturé dans l’application.' : 'ATTENTION : exercice non clôturé, chiffres provisoires.', '',
  ].join('\r\n');
  files.push({ name: 'LISEZMOI.txt', data: E.latin9(readme) });
  return { blob: zip(files), name: `Dossier_comptable_${stem(s, ex)}.zip` };
}

// ---------------------------------------------------------------------------
// Sauvegarde
// ---------------------------------------------------------------------------

export async function buildBackup(data, getAttachment) {
  const all = [...data.sales, ...data.purchases, ...data.operations];
  const ids = new Set(all.map((x) => x.attachmentId).filter(Boolean));
  const atts = [], files = [];
  for (const id of ids) {
    const a = await getAttachment(id);
    if (!a) continue;
    atts.push({ id, type: a.type, name: a.name });
    files.push({ name: `attachments/${id}`, data: a.data });
  }
  const json = JSON.stringify({ app: 'compta-sas', version: 1, exportedAt: new Date().toISOString(), settings: data.settings,
    sales: data.sales, purchases: data.purchases, operations: data.operations, attachments: atts }, null, 1);
  return { blob: zip([{ name: 'backup.json', data: json }, ...files]), name: `Sauvegarde_ComptaSAS_${E.today()}.zip` };
}

export function readBackup(buffer) {
  const entries = unzip(buffer);
  if (!entries['backup.json']) throw new Error("Ce fichier n'est pas une sauvegarde Compta SAS.");
  const b = JSON.parse(new TextDecoder().decode(entries['backup.json']));
  if (b.app !== 'compta-sas') throw new Error(b.app === 'compta-ae' ? "C'est une sauvegarde de l'app micro-entreprise : restaurez-la dans Compta AE." : "Ce fichier n'est pas une sauvegarde Compta SAS.");
  const attachments = (b.attachments || []).map((a) => ({ ...a, data: entries[`attachments/${a.id}`] })).filter((a) => a.data);
  return { settings: E.withDefaults(b.settings), sales: b.sales || [], purchases: b.purchases || [], operations: b.operations || [], attachments };
}
