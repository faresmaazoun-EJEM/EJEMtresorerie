# EJEM – Trésorerie prévisionnelle

Page web du tableau de bord de trésorerie EJEM (GitHub Pages).

- Aucune donnée ni clé dans ce dépôt : les chiffres viennent d'un relais Google Apps Script privé, protégé par un code.
- `config.js` contient seulement l'adresse publique du relais.
- Sans adresse de relais (ou avec `?demo=1`), la page s'ouvre en mode démonstration avec des données fictives.

## Lien avec EJEM Pilotage

Le relais répond aussi à l'action `pilotage` (fichier `relais/Pilotage.gs`), protégée par le secret `PILOTAGE_SECRET` (propriété du script, copiée depuis le relais Pilotage). Elle relit Odoo en lecture seule et renvoie seulement les chiffres du tableau de bord de direction.

Depuis le 17/12/2026, elle lit aussi pour Pilotage le CA, la marge, les devis, le stock et l'historique 12 mois (options `commercial`, `odoo: 'camarge'`, `odoo: 'historique'`) : le relais Pilotage, sur le compte partagé contact@ejem.tn, n'a plus de clé Odoo. Seule la clé de l'appli Trésorerie, sur le Gmail de Fares, lit Odoo.

- Le calcul utilisé est `relais/Calcul.gs`, **généré** à partir de `app.js` : après tout changement du calcul de la page, lancer `npm run calcul`, puis `npm test` (le test vérifie que la copie est à jour).
- Dans le projet Apps Script, ajouter les fichiers `Calcul.gs` et `Pilotage.gs` à côté de `Code.gs`, puis déployer une nouvelle version.
