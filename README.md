# EJEM – Trésorerie prévisionnelle

Page web du tableau de bord de trésorerie EJEM (GitHub Pages).

- Aucune donnée ni clé dans ce dépôt : les chiffres viennent d'un relais Google Apps Script privé, protégé par un code.
- `config.js` contient seulement l'adresse publique du relais.
- Sans adresse de relais (ou avec `?demo=1`), la page s'ouvre en mode démonstration avec des données fictives.

## Chiffres du mois (bande « direction »)

EJEM Pilotage a été supprimé le 17/12/2026 : ses chiffres de direction sont en haut du Tableau de bord, dans une bande de 7 chiffres comparés au mois dernier (pas de cible ni d'alerte, la couleur dit seulement la tendance).

- CA HT du mois, marge brute, devis sans réponse (7 à 90 j), valeur du stock, stock dormant (180 j) : lus dans Odoo par `relais/Direction.gs` à chaque « Actualiser » (lecture seule, même clé que la trésorerie).
- Trésorerie − dettes fournisseurs, traites à recevoir − à payer à 30 j : calculés par la page (fonction `direction()` de `app.js`).
- Comparaison : CA au même jour du mois dernier, marge du mois dernier complet, les autres avec la photo prise le 1er de chaque mois à 6 h (déclencheur `photoDuMois`, fichier `mois-AAAA-MM.json` du dossier Drive privé). Sans photo, « trésorerie − dettes » est relu dans la comptabilité (≈).
- `relais/Calcul.gs` est **généré** à partir de `app.js` : après tout changement du calcul, lancer `npm run calcul`, puis `npm test`.
- Dans le projet Apps Script : fichiers `Code.gs`, `Calcul.gs`, `Direction.gs` (supprimer `Pilotage.gs`), puis déployer une nouvelle version.

## Paiements en cours et factures ouvertes

Un paiement « en cours » pas encore lettré dans Odoo laisse sa facture ouverte. Le relais lit la part non lettrée de chaque paiement et `deduire()` (`app.js`) la retire des factures ouvertes du même partenaire : même montant d'abord, puis la plus ancienne échéance. Seuls les paiements comptés dans la prévision sont déduits ; pour un paiement « à vérifier » ou exclu, c'est la facture qui reste comptée. Une information du tableau de bord nomme les paiements à lettrer.
