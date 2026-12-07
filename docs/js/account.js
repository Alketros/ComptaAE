// État du compte bancaire : solde de départ saisi par l'utilisateur, puis
// encaissements, achats et mouvements manuels (retraits, apports, URSSAF…).
import * as F from './fiscal.js';

export const MOVE_TYPES = {
  withdraw: { label: 'Retrait vers mon compte perso', short: 'Retrait', sign: -1, icon: '↗️' },
  deposit: { label: 'Apport / remboursement', short: 'Apport', sign: 1, icon: '↙️' },
  urssaf: { label: 'Paiement URSSAF', short: 'URSSAF', sign: -1, icon: '🏛️' },
  expense: { label: 'Autre dépense', short: 'Dépense', sign: -1, icon: '💸' },
  income: { label: 'Autre entrée', short: 'Entrée', sign: 1, icon: '💰' },
  adjust: { label: 'Ajustement au relevé', short: 'Ajustement', sign: 0, icon: '⚖️' },   // montant signé
};

/** Les ventes et achats en espèces ne passent pas par le compte bancaire. */
const onAccount = (x) => x.method !== 'especes';

/**
 * Point de départ : { amount, date, setAt, baseline: [ids déjà compris dans le solde] }.
 * Les opérations datées du jour de départ et déjà saisies à ce moment-là sont
 * supposées incluses dans le solde indiqué.
 */
export function makeStart(state, amount, date) {
  const baseline = [
    ...state.sales.filter((x) => x.paymentDate === date).map((x) => x.id),
    ...state.purchases.filter((x) => x.date === date).map((x) => x.id),
  ];
  return { amount: F.round2(amount), date, setAt: new Date().toISOString(), baseline };
}

export const moveAmount = (m) => F.round2(MOVE_TYPES[m.type]?.sign ? MOVE_TYPES[m.type].sign * Math.abs(m.amount) : m.amount);

export function accountState(state, now = F.today()) {
  const s = state.settings;
  const start = s.account;
  if (!start) return null;
  const base = new Set(start.baseline || []);
  const counts = (date, id) => date > start.date || (date === start.date && !base.has(id));

  const flows = [];
  for (const x of state.sales) {
    if (x.paymentDate && onAccount(x) && counts(x.paymentDate, x.id)) {
      flows.push({ id: 's' + x.id, date: x.paymentDate, kind: 'sale', label: x.client, detail: x.label, amount: F.round2(x.amount), ref: x });
    }
  }
  for (const p of state.purchases) {
    if (onAccount(p) && counts(p.date, p.id)) {
      flows.push({ id: 'p' + p.id, date: p.date, kind: 'purchase', label: p.supplier, detail: p.label, amount: -F.round2(p.amount), ref: p });
    }
  }
  for (const m of state.movements || []) {
    if (m.date >= start.date) {
      flows.push({ id: 'm' + m.id, date: m.date, kind: 'move', label: m.label || MOVE_TYPES[m.type]?.label, detail: MOVE_TYPES[m.type]?.short, amount: moveAmount(m), ref: m });
    }
  }

  const past = flows.filter((f) => f.date <= now).sort((a, b) => a.date.localeCompare(b.date) || (a.ref.createdAt || '').localeCompare(b.ref.createdAt || ''));
  let balance = start.amount;
  for (const f of past) { balance = F.round2(balance + f.amount); f.balance = balance; }
  const future = flows.filter((f) => f.date > now).sort((a, b) => a.date.localeCompare(b.date));

  // À encaisser : factures émises non payées (hors espèces)
  const receivables = state.sales.filter((x) => !x.paymentDate && onAccount(x));
  const receivableTotal = F.round2(receivables.reduce((a, x) => a + x.amount, 0));

  // URSSAF à payer : périodes dont l'échéance tombe après le point de départ et non marquées payées
  const urssaf = [];
  const cur = F.period(now, s.frequency);
  let p = F.period(start.date, s.frequency);
  while (F.prevPeriod(p, s.frequency).deadline >= start.date) p = F.prevPeriod(p, s.frequency);
  for (let guard = 0; guard < 40 && p.start <= cur.start; guard++, p = F.nextPeriod(p, s.frequency)) {
    if (p.deadline < start.date) continue;
    const paid = (state.movements || []).some((m) => m.type === 'urssaf' && m.period === p.key);
    if (paid) continue;
    const amount = F.summary(state.sales, state.purchases, [p.start, p.end], s).urssaf;
    if (amount > 0) urssaf.push({ key: p.key, label: p.label, deadline: p.deadline, amount, running: p.key === cur.key });
  }
  const urssafTotal = F.round2(urssaf.reduce((a, u) => a + u.amount, 0));
  const futureTotal = F.round2(future.reduce((a, f) => a + f.amount, 0));

  return {
    start, current: balance, past: past.reverse(), future, receivables, receivableTotal, urssaf, urssafTotal, futureTotal,
    projected: F.round2(balance + receivableTotal - urssafTotal + futureTotal),
    cashSales: F.round2(state.sales.filter((x) => x.method === 'especes' && x.paymentDate && x.paymentDate >= start.date).reduce((a, x) => a + x.amount, 0)),
  };
}
