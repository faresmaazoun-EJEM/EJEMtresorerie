# EJEM – Trésorerie prévisionnelle

Page web du tableau de bord de trésorerie EJEM (GitHub Pages).

- Aucune donnée ni clé dans ce dépôt : les chiffres viennent d'un relais Google Apps Script privé, protégé par un code.
- `config.js` contient seulement l'adresse publique du relais.
- Sans adresse de relais (ou avec `?demo=1`), la page s'ouvre en mode démonstration avec des données fictives.

## Lien avec EJEM Pilotage

Le relais répond aussi à l'action `pilotage` (fichier `relais/Pilotage.gs`), protégée par le secret `PILOTAGE_SECRET` (propriété du script, copiée depuis le relais Pilotage). Elle relit Odoo en lecture seule et renvoie seulement les chiffres du tableau de bord de direction.

- Le calcul utilisé est `relais/Calcul.gs`, **généré** à partir de `app.js` : après tout changement du calcul de la page, lancer `npm run calcul`, puis `npm test` (le test vérifie que la copie est à jour).
- Dans le projet Apps Script, ajouter les fichiers `Calcul.gs` et `Pilotage.gs` à côté de `Code.gs`, puis déployer une nouvelle version.
