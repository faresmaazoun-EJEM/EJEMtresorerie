/**
 * EJEM Trésorerie – résumé pour le widget iPhone (Claude).
 * À chaque lecture d'Odoo (bouton Actualiser, photo du lundi, photo du mois), le relais écrit dans le dossier Drive privé
 * un petit fichier « ejem-tresorerie-widget.json » avec les chiffres que le widget affiche. Le widget le lit avec le
 * connecteur Google Drive de Fares (lecture seule). Ce fichier ne contient ni clé ni code d'accès.
 * Une panne ici n'empêche jamais l'actualisation de la page.
 */
var WIDGET_FICHIER = 'ejem-tresorerie-widget.json';

function widgetTexte_(s, n) { return String(s == null ? '' : s).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, n); }
function widgetR0_(x) { return isFinite(x) ? Math.round(x) : null; }

/** Construit le résumé (sans écrire) : testable. */
function resumeWidget_(raw, P) {
  var R = CALCUL_.compute(raw, P, { noAge: true }), d = CALCUL_.direction(raw, R);
  var dir = raw.direction || {}, v = dir.valeurs || {}, prec = dir.prec || {};
  var inj = (R.injects || []).slice().sort(function (a, b) { return a.before < b.before ? -1 : 1; })[0] || null;
  return {
    at: raw.readAt,
    solde: widgetR0_(R.totalStart),
    abc: widgetR0_(R.start.abc), att: widgetR0_(R.start.att),
    matelas: widgetR0_(R.matelas),
    jours: isFinite(R.jours) ? Math.round(R.jours) : null,
    pb: widgetR0_(R.pbP.v), pbDate: R.pbP.d,
    besoin: inj ? { compte: inj.acc === 'abc' ? 'ABC' : 'Attijari', montant: widgetR0_(inj.amount), avant: inj.before,
      virement: widgetR0_(Math.min(inj.spare || 0, inj.amount)), prudent: !!inj.onlyPrudent } : null,
    alertes: (R.alerts || []).filter(function (a) { return a.lvl === 'r'; }).slice(0, 6).map(function (a) { return widgetTexte_(a.txt, 160); }),
    dir: { ca: widgetR0_(v.ca), mg: v.mg == null ? null : v.mg, dv: widgetR0_(v.dv), vs: widgetR0_(v.vs), sd: widgetR0_(v.sd), net: d.net, str: d.str },
    prec: { ca: widgetR0_(prec.ca), mg: prec.mg == null ? null : prec.mg, dv: widgetR0_(prec.dv), vs: widgetR0_(prec.vs), sd: widgetR0_(prec.sd),
      net: widgetR0_(prec.net), str: widgetR0_(prec.str) }
  };
}

/** Appelé par refresh_ après l'écriture de derniere-lecture.json. */
function ecrireResumeWidget_(raw) {
  try {
    var saved = readFile_('parametres.json');
    var P = CALCUL_.merge(CALCUL_.DEFAULTS, saved ? JSON.parse(saved) : null);
    writeFile_(folder_(), WIDGET_FICHIER, JSON.stringify(resumeWidget_(raw, P)));
  } catch (e) { /* le widget garde le résumé précédent */ }
}
