import { expect, test } from 'vitest';
import { blocsGuide, morceaux } from './aideTexte';

test('le guide en markdown devient des titres, paragraphes et listes (imbriquées)', () => {
  const md = '# Titre\n\n**Avant :** tablette chargée.\n\n1. **Choisir** le DAB.\n2. Remplir :\n   1. Identification\n   2. Préventif\n\n## Bon à savoir\n- Point A\n- Point B';
  expect(blocsGuide(md)).toEqual([
    { type: 'titre', niveau: 1, texte: 'Titre' },
    { type: 'para', texte: '**Avant :** tablette chargée.' },
    { type: 'liste', ordonnee: true, items: [{ texte: '**Choisir** le DAB.', sous: [] }, { texte: 'Remplir :', sous: ['Identification', 'Préventif'] }] },
    { type: 'titre', niveau: 2, texte: 'Bon à savoir' },
    { type: 'liste', ordonnee: false, items: [{ texte: 'Point A', sous: [] }, { texte: 'Point B', sous: [] }] },
  ]);
});

test('le gras est repéré dans le texte', () => {
  expect(morceaux('a **b** c')).toEqual([{ gras: false, texte: 'a ' }, { gras: true, texte: 'b' }, { gras: false, texte: ' c' }]);
});
