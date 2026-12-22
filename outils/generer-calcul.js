// Copie le calcul de la page (app.js) dans le relais (relais/Calcul.gs), à l'identique, pour la photo du 1er du mois (relais/Direction.gs).
// Lancer après chaque changement du calcul : node outils/generer-calcul.js   (le test tests/calcul.test.js le vérifie).
const fs = require('fs');
const path = require('path');
const ici = path.join(__dirname, '..');
const lignes = fs.readFileSync(path.join(ici, 'app.js'), 'utf8').split('\n');

function bloc(debut, fin) {
  const i = lignes.findIndex((l) => l.startsWith(debut));
  if (i < 0) throw new Error('introuvable dans app.js : ' + debut);
  if (fin === null) return lignes[i];
  let j = i; while (!lignes[j].startsWith(fin) && !(j === i && lignes[i].trim().endsWith('}'))) j++;
  return lignes.slice(i, j + 1).join('\n');
}
const fonctions = ['esc', 'clone', 'fmt', 'tnd', 'pad', 'parseD', 'isoD', 'addDays', 'diffDays', 'dm', 'dmy', 'num', 'merge', 'shortName', 'deduire', 'compute', 'direction'];
const morceaux = [bloc('var H = ', null), bloc('var MOIS = ', null), bloc('var DEFAULTS = ', '};')].concat(fonctions.map((f) => bloc('function ' + f + '(', '}')));

function generer() {
  return '/* FICHIER GÉNÉRÉ par outils/generer-calcul.js à partir de app.js : ne pas modifier à la main. */\n' +
    '/* Le calcul de la page Trésorerie, à l\'identique, pour la photo du 1er du mois (Direction.gs). */\n' +
    'var CALCUL_ = (function () {\n\'use strict\';\n' + morceaux.join('\n') +
    '\nreturn { compute: compute, direction: direction, DEFAULTS: DEFAULTS, merge: merge, addDays: addDays, diffDays: diffDays };\n})();\n';
}
module.exports = generer;
if (require.main === module) {
  fs.writeFileSync(path.join(ici, 'relais', 'Calcul.gs'), generer());
  console.log('relais/Calcul.gs régénéré');
}
