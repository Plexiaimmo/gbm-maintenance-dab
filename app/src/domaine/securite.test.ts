import { expect, test } from 'vitest';
import { alertesSecurite, LOGICIELS_LICENCE } from './securite';

test('trois logiciels sous licence à contrôler sur chaque DAB', () => {
  expect(LOGICIELS_LICENCE.map((l) => l.cle)).toEqual(['antivirus', 'atmeye', 'vynamic_view']);
});

test('tout en ordre : aucune alerte', () => {
  expect(alertesSecurite({ licences: { antivirus: 'actif', atmeye: 'actif', vynamic_view: 'actif' }, image_systeme: 'sauvegardee', camera: 'ok' })).toEqual([]);
});

test('chaque problème devient une alerte lisible pour l’administrateur', () => {
  expect(alertesSecurite({
    licences: { antivirus: 'inactive', atmeye: 'absent', vynamic_view: 'inconnu' }, antivirus_nom: 'McAfee',
    image_systeme: 'absente', camera: 'panne',
  })).toEqual([
    'Antivirus (McAfee) : licence expirée ou inactive', 'ATMeye : non installé', 'Vynamic View : non vérifié',
    'Image système : aucune sauvegarde', 'Caméra : installée mais ne fonctionne pas',
  ]);
});

test('système inaccessible : seule la caméra est jugée (les logiciels sont déjà signalés comme non vérifiables)', () => {
  expect(alertesSecurite({ acces_impossible: true, camera: 'absente' })).toEqual(['Caméra : absente']);
});
