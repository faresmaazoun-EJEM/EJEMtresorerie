# Bureau animé EJEM

Page en lecture seule qui montre l'activité du jour : personnages, camions et leur programme, décharges, points à voir.

- `index.html`, `config.js` : la page (GitHub Pages, `/EJEMtresorerie/bureau/`). Elle ne contient **aucune donnée** : tout arrive du relais après le code d'accès.
- `relais/` : projet Google Apps Script du compte contact@ejem.tn. Lit les mails avec le droit Google `gmail.readonly` et demande l'activité Odoo au relais Trésorerie (`../relais/Bureau.gs`). **Aucune clé Odoo ici.**
- `relais/Reglage.exemple.gs` : modèle du réglage de l'équipe. Le vrai `Reglage.gs` (prénoms, adresses, places) reste dans le projet Google, jamais sur GitHub.
- `tests/` : `npm test` (données inventées).

## Mise en place

1. Relais Trésorerie : ajouter `Bureau.gs` et la ligne `bureau` de `Code.gs`, publier une nouvelle version, puis exécuter `relierBureau()`.
2. Compte contact@ejem.tn : nouveau projet Apps Script avec `Code.gs`, `Logique.gs`, `Reglage.gs`, `appsscript.json`. Propriétés : `ODOO_RELAIS`, `CODE` (code choisi ; effacé à la première connexion, seule son empreinte reste).
3. Dans les 15 minutes, exécuter `tester()` une fois (autorisations + secret partagé, créé et échangé entre les deux relais sans copie), puis Déployer › Application Web, « Exécuter en tant que : moi », accès « Tout le monde ».
4. Mettre l'adresse `/exec` dans `config.js`.

Changer de code : remettre une propriété `CODE`. Les appareils déjà connectés devront entrer le nouveau.
