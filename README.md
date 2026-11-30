# Compta AE

Comptabilité simple pour auto-entrepreneur, à utiliser sur iPhone :
livre des recettes, registre des achats (avec lecture automatique des factures PDF et des photos de tickets),
tableau de bord URSSAF, exports PDF / Excel / dossier complet pour un contrôle.

**App micro-entreprise : https://alketros.github.io/ComptaAE/**

**App société (SAS / SASU) : https://alketros.github.io/ComptaAE/sas/**

Les deux apps sont indépendantes (icônes, données et sauvegardes séparées) : installez chacune sur l'écran d'accueil.

## Installation sur l'iPhone (une seule fois)

1. Ouvrez le lien ci-dessus dans **Safari**.
2. Touchez le bouton **Partager** (carré avec une flèche), puis **« Sur l'écran d'accueil »**.
3. Utilisez ensuite toujours l'icône **Compta AE** de l'écran d'accueil.

C'est tout : pas d'App Store, pas de compte, pas d'expiration. L'app fonctionne aussi sans connexion.

## Vos données

- Elles restent **uniquement dans votre iPhone** (rien n'est envoyé sur internet, ni dans ce dépôt GitHub).
- Une fois par mois : onglet **Export → Créer une sauvegarde → Enregistrer dans Fichiers → iCloud Drive**.
  Si vous changez de téléphone ou supprimez l'icône, il suffit de restaurer cette sauvegarde.

## Compta SAS en bref

Comptabilité complète d'une petite SAS, tenue à partir de saisies simples :
ventes, achats (lecture automatique des factures), opérations de banque (capital, apports
et remboursements d'associés, TVA, impôts, emprunt…). L'app génère les écritures en partie double
(plan comptable général) et produit :

- le **FEC** (fichier des écritures comptables exigé en cas de contrôle fiscal),
- journal, grand livre, balance, compte de résultat et bilan simplifiés (PDF et Excel),
- le suivi et l'aide à la déclaration de **TVA** (franchise, réel simplifié ou normal),
- la **clôture d'exercice** (stock, amortissements, impôt sur les sociétés, verrouillage),
- un **dossier complet** à transmettre à un expert-comptable.

Ne sont pas couverts : la paie, la liasse fiscale, la facturation électronique (obligatoire
en émission pour les PME au 1er septembre 2027, en réception depuis le 1er septembre 2026).

## Contenu du dépôt

- `docs/` : l'app micro-entreprise (publiée par GitHub Pages).
- `docs/sas/` : l'app société.
- `archive-ios-natif/` : ancienne version Swift (non utilisée, nécessite un Mac).
