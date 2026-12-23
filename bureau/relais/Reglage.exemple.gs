/** Modèle du réglage de l'équipe. Le vrai fichier Reglage.gs reste dans le projet Google : jamais sur GitHub. */
var REGLAGE = {
  decharge: 'decharge@exemple.tn',
  partagees: ['contact@exemple.tn', 'ventes@exemple.tn'],
  gens: [
    { n: 'Alice', p: 'Assistante', zone: 'Siège', uid: 101, emp: 1, x: 178, y: 226, h: '#3b241a', c: '#c2553f', l: 1 },
    { n: 'Bruno', p: 'Chauffeur', zone: 'Dépôt', emp: 2, sig: 'BRUNO', adresses: ['chauffeur@exemple.tn'], x: 306, y: 100, m: 1, a: 288, b: 322, v: 0.23, h: '#4a4a4e', c: '#2f6f9f', cam: 'Jumper' }
  ],
  camions: { Jumper: { alias: ['CITROEN', 'JUMPER'], w: 26, h: 15 } }
};
