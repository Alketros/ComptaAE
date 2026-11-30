// Plan comptable général (PCG) simplifié, avec des libellés compréhensibles.
// Chaque choix « en langage courant » de l'app correspond à un compte officiel.

export const ACCOUNTS = {
  '101300': 'Capital souscrit, appelé, versé',
  '106100': 'Réserve légale',
  '110000': 'Report à nouveau (solde créditeur)',
  '119000': 'Report à nouveau (solde débiteur)',
  '120000': "Résultat de l'exercice (bénéfice)",
  '129000': "Résultat de l'exercice (perte)",
  '164000': 'Emprunts auprès des établissements de crédit',
  '215400': 'Matériel industriel / outillage',
  '218300': 'Matériel de bureau et informatique',
  '218400': 'Mobilier',
  '281540': 'Amortissements du matériel industriel',
  '281830': 'Amortissements du matériel informatique',
  '281840': 'Amortissements du mobilier',
  '370000': 'Stocks de marchandises',
  '401000': 'Fournisseurs',
  '411000': 'Clients',
  '421000': 'Personnel - rémunérations dues',
  '431000': 'Sécurité sociale',
  '444000': "État - impôt sur les bénéfices",
  '445510': 'TVA à décaisser',
  '445620': 'TVA déductible sur immobilisations',
  '445660': 'TVA déductible sur autres biens et services',
  '445670': 'Crédit de TVA à reporter',
  '445710': 'TVA collectée',
  '445810': 'Acomptes de TVA (régime simplifié)',
  '455000': 'Associés - comptes courants',
  '512000': 'Banque',
  '530000': 'Caisse',
  '601000': 'Achats de matières premières',
  '603700': 'Variation des stocks de marchandises',
  '604000': "Achats de prestations / sous-traitance",
  '606100': 'Fournitures non stockables (eau, énergie)',
  '606300': "Petit équipement (moins de 500 € HT)",
  '606400': 'Fournitures administratives',
  '607000': 'Achats de marchandises',
  '613200': 'Locations immobilières (loyer)',
  '613500': 'Locations mobilières, logiciels et abonnements',
  '615000': 'Entretien et réparations',
  '616000': "Primes d'assurance",
  '618100': 'Documentation générale',
  '618500': 'Frais de colloques, salons, formations',
  '622600': 'Honoraires (comptable, avocat…)',
  '622700': "Frais d'actes et de contentieux (greffe, formalités)",
  '623000': 'Publicité, publications, relations publiques',
  '624100': 'Transports sur achats et ventes (frais de port)',
  '625100': 'Voyages et déplacements',
  '625700': "Réceptions (repas d'affaires)",
  '626000': 'Frais postaux et de télécommunications',
  '627000': 'Services bancaires et assimilés',
  '628100': 'Cotisations (associations professionnelles)',
  '635110': 'Cotisation foncière des entreprises (CFE)',
  '637000': 'Autres impôts et taxes',
  '641000': 'Rémunération du dirigeant / personnel',
  '645000': 'Charges de sécurité sociale',
  '661100': "Intérêts des emprunts",
  '671000': 'Charges exceptionnelles',
  '681120': 'Dotations aux amortissements des immobilisations',
  '695000': 'Impôt sur les bénéfices',
  '706000': 'Prestations de services',
  '707000': 'Ventes de marchandises',
  '708000': 'Produits des activités annexes',
  '708500': 'Ports et frais accessoires facturés',
  '758000': 'Produits divers de gestion courante',
  '771000': 'Produits exceptionnels',
};

export const accountLabel = (n) => ACCOUNTS[n] || 'Compte ' + n;

/** Catégories de vente (compte de produit). */
export const SALE_KINDS = {
  goods: { label: 'Vente de marchandises', account: '707000', service: false },
  service: { label: 'Prestation de services', account: '706000', service: true },
  shipping: { label: 'Frais de port refacturés', account: '708500', service: true },
  other: { label: 'Autre produit annexe', account: '708000', service: true },
};

/**
 * Catégories d'achat proposées à l'utilisateur.
 * goods : TVA déductible à la date de facture (biens) ; sinon à la date de paiement (services).
 * asset : immobilisation (amortie sur plusieurs années).
 */
export const PURCHASE_KINDS = {
  stock: { label: 'Marchandises à revendre (stock)', account: '607000', goods: true, icon: '📦' },
  raw: { label: 'Matières premières', account: '601000', goods: true, icon: '🧱' },
  smallEquip: { label: 'Petit matériel (moins de 500 € HT)', account: '606300', goods: true, icon: '🔧' },
  office: { label: 'Fournitures de bureau', account: '606400', goods: true, icon: '📎' },
  shipping: { label: 'Frais de port / emballages', account: '624100', goods: false, icon: '🚚' },
  software: { label: 'Logiciels, abonnements, hébergement', account: '613500', goods: false, icon: '🧩' },
  subcontract: { label: 'Prestations achetées / sous-traitance', account: '604000', goods: false, icon: '🤝' },
  rent: { label: 'Loyer / location de local', account: '613200', goods: false, icon: '🏠' },
  energy: { label: 'Eau, électricité', account: '606100', goods: true, icon: '💡' },
  insurance: { label: 'Assurances', account: '616000', goods: false, icon: '🛡️' },
  fees: { label: 'Honoraires (comptable, avocat…)', account: '622600', goods: false, icon: '⚖️' },
  legal: { label: 'Frais de greffe, formalités, création', account: '622700', goods: false, icon: '🏛️' },
  ads: { label: 'Publicité, marketing, salons', account: '623000', goods: false, icon: '📣' },
  travel: { label: 'Déplacements, transport, hôtel', account: '625100', goods: false, icon: '🚗' },
  meals: { label: "Repas d'affaires", account: '625700', goods: false, icon: '🍽️' },
  telecom: { label: 'Téléphone, internet, poste', account: '626000', goods: false, icon: '📶' },
  bank: { label: 'Frais bancaires', account: '627000', goods: false, icon: '🏦' },
  training: { label: 'Formation, documentation', account: '618500', goods: false, icon: '🎓' },
  repairs: { label: 'Entretien, réparations', account: '615000', goods: false, icon: '🛠️' },
  memberships: { label: 'Cotisations professionnelles', account: '628100', goods: false, icon: '🪪' },
  assetIT: { label: 'Matériel informatique (500 € HT et plus)', account: '218300', goods: true, asset: true, years: 3, amort: '281830', icon: '💻' },
  assetFurniture: { label: 'Mobilier (500 € HT et plus)', account: '218400', goods: true, asset: true, years: 10, amort: '281840', icon: '🪑' },
  assetTools: { label: 'Machine, outillage (500 € HT et plus)', account: '215400', goods: true, asset: true, years: 5, amort: '281540', icon: '⚙️' },
  other: { label: 'Autre charge', account: '671000', goods: false, icon: '🧾' },
};

/**
 * Opérations de banque et opérations diverses, sans facture.
 * debit / credit : comptes mouvementés. 'ASSOC' = compte courant de l'associé choisi.
 */
export const OPERATIONS = {
  capital: { label: 'Dépôt du capital social', help: "L'argent versé par les associés à la création.", debit: '512000', credit: '101300', icon: '🏁' },
  assocIn: { label: "Apport d'un associé (compte courant)", help: "Un associé prête de l'argent à la société.", debit: '512000', credit: 'ASSOC', icon: '➕', assoc: true },
  assocOut: { label: 'Remboursement à un associé', help: 'La société rend à un associé de l’argent qu’il avait avancé.', debit: 'ASSOC', credit: '512000', icon: '➖', assoc: true },
  vatPay: { label: 'Paiement de la TVA', help: 'Le montant payé aux impôts après une déclaration de TVA.', debit: '445510', credit: '512000', icon: '🧾' },
  vatInstallment: { label: 'Acompte de TVA (régime simplifié)', help: 'Acomptes de juillet et décembre.', debit: '445810', credit: '512000', icon: '🧾' },
  vatRefund: { label: 'Remboursement de crédit de TVA', help: 'Les impôts vous remboursent un crédit de TVA.', debit: '512000', credit: '445670', icon: '💶' },
  isPay: { label: "Paiement de l'impôt sur les sociétés", help: 'Acompte ou solde d’IS.', debit: '444000', credit: '512000', icon: '🏛️' },
  cfe: { label: 'Paiement de la CFE', help: 'Cotisation foncière des entreprises (fin d’année).', debit: '635110', credit: '512000', icon: '🏢' },
  tax: { label: 'Autre impôt ou taxe', help: '', debit: '637000', credit: '512000', icon: '🏛️' },
  bankFees: { label: 'Frais bancaires (sans facture)', help: 'Frais prélevés directement par la banque.', debit: '627000', credit: '512000', icon: '🏦' },
  salary: { label: 'Rémunération du président (net versé)', help: 'À compléter par le comptable ou un logiciel de paie.', debit: '641000', credit: '512000', icon: '👤' },
  social: { label: 'Cotisations sociales (URSSAF…)', help: 'Charges sociales payées pour le dirigeant.', debit: '645000', credit: '512000', icon: '👥' },
  loanIn: { label: 'Emprunt bancaire reçu', help: '', debit: '512000', credit: '164000', icon: '🏦' },
  loanOut: { label: "Remboursement d'emprunt (capital)", help: 'Partie capital de l’échéance.', debit: '164000', credit: '512000', icon: '🏦' },
  interest: { label: "Intérêts d'emprunt", help: 'Partie intérêts de l’échéance.', debit: '661100', credit: '512000', icon: '📉' },
  otherIn: { label: 'Autre encaissement', help: 'Ex : remboursement, produit divers.', debit: '512000', credit: '758000', icon: '⬇️' },
  otherOut: { label: 'Autre dépense sans facture', help: '', debit: '671000', credit: '512000', icon: '⬆️' },
};

export const VAT_RATES = [20, 10, 5.5, 2.1, 0];

export const METHODS = {
  virement: 'Virement', carte: 'Carte bancaire', prelevement: 'Prélèvement', cheque: 'Chèque',
  especes: 'Espèces', paypal: 'PayPal / Stripe / plateforme', autre: 'Autre',
};
