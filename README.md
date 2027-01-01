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

## Kilométrage de l'appli Carburant (seule écriture dans Odoo)

`relais/Kilometrage.gs` reçoit chaque dimanche les kilométrages d'EJEM Carburant et les ajoute à l'odomètre du véhicule (Parc automobile). Il ne peut écrire que sur ce modèle : ajouter un relevé, ou corriger un relevé qu'il a créé. Un km à plus de 2 000 km du plus haut relevé d'Odoo est refusé (20 000 km pour un rattrapage confirmé à la main).

1. Coller `Code.gs` et `Kilometrage.gs`, puis déployer une nouvelle version.
2. Lancer `relierKilometrage()` ici, puis `lierKilometrage()` dans le projet EJEM Carburant dans les 15 minutes : le secret, propre à cette liaison, passe tout seul.
3. Le relais contrôle sans rien écrire jusqu'à `autoriserEcritureKilometrage()`. `couperEcritureKilometrage()` coupe l'écriture à tout moment.

## Paiements en cours et factures ouvertes

Un paiement « en cours » pas encore lettré dans Odoo laisse sa facture ouverte. Le relais lit la part non lettrée de chaque paiement et `deduire()` (`app.js`) la retire des factures ouvertes du même partenaire : même montant d'abord, puis la plus ancienne échéance. Seuls les paiements comptés dans la prévision sont déduits ; pour un paiement « à vérifier » ou exclu, c'est la facture qui reste comptée. Une information du tableau de bord nomme les paiements à lettrer.

## Accès, alertes et copies

- Code faux 5 fois : accès bloqué 1 heure et mail au propriétaire du dossier privé. Sans code défini, personne n'entre (`definirCode()`).
- Panne (Odoo, Google) ou photo automatique ratée : un mail, un toutes les 6 heures au plus par sujet. Le mail part avec le droit Gmail déjà donné pour le widget.
- `ODOO_CLE_EXPIRE` (Propriétés du script, AAAA-MM-JJ, facultatif) : rappel par mail 30 jours puis 7 jours avant la fin de la clé Odoo.
- Avant le premier enregistrement du jour, `parametres.json` est copié dans le sous-dossier « Copies » : 14 jours, puis une copie par mois pendant un an.
- « Actualiser » lit Odoo par groupes (`lecteur_`, `o.prevoir`). Une lecture absente du groupe est faite seule : le résultat est le même.
- La page n'exécute que ses propres fichiers et n'envoie rien ailleurs que chez Google (`Content-Security-Policy` de `index.html`).
