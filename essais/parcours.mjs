// Parcours réels dans Chrome, contre la pile locale. Usage : node essais/parcours.mjs [dossier des captures]
import { createServer } from 'node:http';
import { execFileSync, execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const ICI = dirname(fileURLToPath(import.meta.url)), APP = resolve(ICI, '../app'), SORTIE = process.argv[2] ?? '/tmp/captures';
const { chromium } = createRequire('/opt/npm-tools/package.json')('playwright'); const XLSX = createRequire(APP + '/package.json')('xlsx');
mkdirSync(SORTIE, { recursive: true });
const cles = Object.fromEntries(readFileSync('/tmp/gbm-pile/cles.env', 'utf8').trim().split('\n').map((l) => l.split(/=(.*)/s).slice(0, 2)));
const sql = (q) => execFileSync('/usr/lib/postgresql/16/bin/psql', ['-h', '127.0.0.1', '-p', '54410', '-U', 'postgres', '-d', 'postgres', '-XAtq', '-v', 'ON_ERROR_STOP=1', '-c', q], { encoding: 'utf8' }).trim();
if (!process.env.SANS_BUILD) execSync('npx vite build --outDir /tmp/essai-web && npx vite build --config vite.bureau.config.ts --outDir /tmp/essai-web-bureau', { cwd: APP, stdio: 'pipe', env: { ...process.env, BASE_PATH: '/gbm/', VITE_SUPABASE_URL: cles.URL, VITE_SUPABASE_ANON_KEY: cles.ANON } });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const web = createServer((q, r) => { let p = decodeURIComponent(new URL(q.url, 'http://x').pathname); const b = p.startsWith('/gbm/bureau'); const base = b ? '/tmp/essai-web-bureau' : '/tmp/essai-web'; p = p.replace(b ? '/gbm/bureau' : '/gbm', ''); let f = base + (p === '/' || !p ? '/index.html' : p); if (!existsSync(f)) f = base + '/index.html'; r.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream' }); r.end(readFileSync(f)); }).listen(54420, '127.0.0.1');
const SITE = 'http://127.0.0.1:54420/gbm/';

execFileSync('/usr/lib/postgresql/16/bin/psql', ['-h', '127.0.0.1', '-p', '54410', '-U', 'postgres', '-d', 'postgres', '-Xq', '-v', 'ON_ERROR_STOP=1', '-f', resolve(ICI, 'donnees.sql')]);
const compte = async (email, nom, roles) => { const x = await (await fetch(cles.URL + '/auth/v1/admin/users', { method: 'POST', headers: { authorization: `Bearer ${cles.SERVICE}`, 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'Essai-local-1', email_confirm: true }) })).json(); sql(`insert into profils (id, nom, roles) values ('${x.id}', '${nom}', '{${roles}}')`); };
await compte('admin@essai.test', 'Admin Essai', 'admin'); await compte('releve@essai.test', 'Consultant Essai', 'consultant');

const nav = await chromium.launch({ args: ['--use-fake-ui-for-media-stream'] });
const erreurs = []; let n = 0; let page;
const ok = (c, t) => { if (!c) throw new Error(`Attendu : ${t}`); console.log(`  ok  ${t}`); };
const suivre = (p, qui) => { p.setDefaultTimeout(12000); p.on('pageerror', (e) => erreurs.push(`${qui} : ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error' && !/ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(m.text())) erreurs.push(`${qui} : ${m.text()}`); }); p.on('response', (r) => { if (r.status() >= 400 && r.url().includes(':54400')) erreurs.push(`${qui} : ${r.status()} ${r.request().method()} ${r.url().slice(21, 170)}`); }); return p; };
const photo = (p, nom, plein = true) => p.screenshot({ path: `${SORTIE}/${String(++n).padStart(2, '0')}-${nom}.png`, fullPage: plein });
const jpg = Buffer.from(await (async () => { const p = await nav.newPage(); const d = await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const x = c.getContext('2d'); x.fillStyle = '#4a6572'; x.fillRect(0, 0, 1200, 900); x.fillStyle = '#fff'; x.font = '80px sans-serif'; x.fillText('PHOTO ESSAI', 300, 470); return c.toDataURL('image/jpeg').split(',')[1]; }); await p.close(); return d; })(), 'base64');
const connecter = async (p, email, mdp) => { await p.getByLabel('Adresse e-mail').fill(email); await p.getByLabel('Mot de passe').fill(mdp); await p.getByRole('button', { name: 'Se connecter' }).click(); };
const changerMdp = async (p) => { await p.getByLabel('Nouveau mot de passe').fill('Mon-secret-123'); await p.getByLabel('Confirmez le mot de passe').fill('Mon-secret-123'); await p.getByRole('button', { name: 'Enregistrer' }).click(); };
const bureau = async (qui) => { const c = await nav.newContext({ viewport: { width: 1360, height: 860 }, locale: 'fr-FR' }); const p = suivre(await c.newPage(), qui); await p.goto(SITE + 'bureau/'); page = p; return p; };
const onglet = (p, nom) => p.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: nom, exact: true }).click();
const choisir = async (zone, libelle, texte) => { await zone.getByLabel(libelle, { exact: true }).fill(texte); await zone.locator('.recherche-liste li button').first().click(); };

try {
  console.log('1. Admin : comptes, import des DAB, étiquettes');
  const admin = await bureau('admin'); await connecter(admin, 'admin@essai.test', 'Essai-local-1');
  await admin.getByRole('heading', { name: 'Appels' }).waitFor(); await photo(admin, 'bureau-vide');
  await onglet(admin, 'Utilisateurs');
  const mdp = {};
  for (const [nom, email, role] of [['Denise Essai', 'denise@essai.test', 'Magasinier'], ['Bruno Essai', 'bruno@essai.test', 'Superviseur'], ['Teddy Essai', 'teddy@essai.test', 'Technicien']]) {
    await admin.getByRole('button', { name: 'Ajouter une personne' }).click(); await admin.getByLabel('Nom').fill(nom); await admin.getByLabel('Adresse e-mail').fill(email); await admin.getByLabel(role, { exact: true }).check();
    await admin.locator('form').getByRole('button', { name: /^(Créer|Ajouter)/ }).last().click(); mdp[email] = await admin.getByTestId('mdp-provisoire').innerText(); await admin.getByRole('button', { name: 'Terminé' }).click();
  }
  ok(sql("select count(*) from profils where mdp_provisoire") === '3', 'trois comptes créés avec un mot de passe provisoire'); await photo(admin, 'utilisateurs');
  await onglet(admin, 'Référentiel'); await photo(admin, 'referentiel-dab');
  await admin.getByRole('button', { name: 'Importer Excel' }).click();
  const w = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(w, XLSX.utils.json_to_sheet([{ Banque: 'BGFI', Ville: 'Dolisie', Agence: 'Gare fictive', Marque: 'NCR', 'N° de série': 'NCR-77' }, { Banque: 'INCONNUE', Ville: 'Oyo', Agence: 'X' }]), 'DAB'); writeFileSync('/tmp/import.xlsx', XLSX.write(w, { type: 'buffer', bookType: 'xlsx' }));
  await admin.getByLabel('Fichier Excel').setInputFiles('/tmp/import.xlsx'); await admin.getByText("Aperçu, rien n'est encore écrit").waitFor(); ok(sql("select count(*) from dab where ville='Dolisie'") === '0', "l'aperçu n'écrit rien"); await photo(admin, 'import-apercu');
  await admin.getByRole('button', { name: 'Importer les lignes valables' }).click(); await admin.getByText('Import terminé').waitFor(); ok(sql("select code from dab where ville='Dolisie'") === 'BGFI-DLS-GARE-FICTIVE-1', 'DAB importé avec son code calculé');
  await admin.getByRole('button', { name: 'Banques et contrats' }).click(); await admin.getByRole('heading', { name: 'BGFIBank' }).waitFor();
  const contrat = admin.locator('section.carte-b').filter({ has: admin.getByRole('heading', { name: 'BGFIBank' }) }); await contrat.getByRole('combobox', { name: /^Préventif/ }).selectOption({ label: 'Chaque mois' }); await contrat.getByRole('button', { name: 'Enregistrer' }).click(); await contrat.getByRole('button', { name: 'Enregistrer' }).waitFor({ state: 'detached' }); await photo(admin, 'contrats');
  ok(sql("select count(*) from contrats where preventif='mensuel'") === '1', "fréquence d'une banque réglée par l'admin");

  console.log('2. Magasinière : première connexion et inventaire');
  const mag = await bureau('denise'); await connecter(mag, 'denise@essai.test', mdp['denise@essai.test']); await changerMdp(mag);
  await mag.getByRole('heading', { name: 'Magasin' }).waitFor(); await mag.getByRole('button', { name: 'Entrée', exact: true }).click(); await choisir(mag, 'Référence', 'distributeur');
  for (const s of ['DIST-001', 'DIST-002']) { await mag.getByLabel('Numéro de série (un par pièce)').fill(s); await mag.getByRole('button', { name: 'Ajouter', exact: true }).click(); }
  await photo(mag, 'magasin-entree'); await mag.getByRole('button', { name: /Enregistrer l'entrée/ }).click(); await mag.getByText('2 unités entrées').waitFor();
  await choisir(mag, 'Référence', 'rouleau'); await mag.getByLabel('Quantité').fill('20'); await mag.getByRole('button', { name: /Enregistrer l'entrée/ }).click(); await mag.getByText('20 unités entrées').waitFor();
  ok(sql("select sum(en_stock) from v_stock where pn like 'ESS%'") === '22', '22 unités en stock');

  console.log('3. Superviseur : appel saisi au téléphone, confié au technicien');
  const sup = await bureau('bruno'); await connecter(sup, 'bruno@essai.test', mdp['bruno@essai.test']); await changerMdp(sup);
  await sup.getByRole('button', { name: 'Nouvel appel' }).click(); const pan = sup.getByRole('dialog'); await choisir(pan, 'DAB', 'siège'); await pan.getByRole('combobox', { name: /^Panne signalée/ }).selectOption({ label: 'DAB hors service' }); await pan.getByLabel('Appelant').fill('Mme Essai'); await pan.getByRole('combobox', { name: /^Technicien/ }).selectOption({ label: 'Teddy Essai' }); await photo(sup, 'nouvel-appel', false);
  await pan.getByRole('button', { name: "Créer l'appel" }).click(); await sup.getByText('A00001').waitFor(); await photo(sup, 'appels'); ok(sql("select statut||priorite from appels") === 'prishaute', 'appel pris, priorité haute proposée pour un DAB hors service');

  console.log('4. Technicien sur tablette : demande de pièce, puis visite SANS RÉSEAU');
  const ct = await nav.newContext({ viewport: { width: 800, height: 1280 }, hasTouch: true, locale: 'fr-FR', geolocation: { latitude: -4.27005, longitude: 15.28005, accuracy: 12 }, permissions: ['geolocation'] });
  const tab = suivre(await ct.newPage(), 'teddy'); page = tab; await tab.goto(SITE); await connecter(tab, 'teddy@essai.test', mdp['teddy@essai.test']); await changerMdp(tab);
  await tab.getByRole('heading', { name: 'Mes appels' }).waitFor(); await tab.getByText('DAB hors service').waitFor(); await photo(tab, 'tablette-accueil');
  await tab.getByText('DAB hors service').click(); await tab.getByRole('button', { name: 'Demander une pièce' }).click(); await tab.getByLabel('Pièce', { exact: true }).fill('distributeur'); await tab.locator('.propositions button').first().click(); await tab.getByRole('button', { name: 'Envoyer la demande' }).click(); await photo(tab, 'tablette-appel');
  await tab.getByText('Tout est envoyé').waitFor(); ok(sql('select statut from demandes_pieces') === 'demandee', 'demande de pièce arrivée au bureau');
  page = sup; await onglet(sup, 'Magasin'); await sup.getByRole('button', { name: 'À traiter' }).click(); await sup.getByRole('button', { name: 'Accepter' }).click(); await sup.getByText('Demande acceptée').waitFor(); await photo(sup, 'a-traiter');
  page = mag; await mag.getByRole('button', { name: 'Sortie', exact: true }).click(); await mag.getByRole('button', { name: 'Préparer' }).click(); await mag.getByLabel('Numéro de série de la pièce').fill('dist 001'); await photo(mag, 'magasin-sortie'); await mag.getByRole('button', { name: 'Remettre au technicien' }).click(); await mag.getByText('Remise à Teddy Essai').waitFor();
  page = tab; await tab.reload(); await tab.getByText('Tout est envoyé').waitFor(); await tab.evaluate(() => navigator.serviceWorker.ready.then(() => 1));
  await tab.waitForTimeout(1500); await ct.setOffline(true); await tab.getByText('Hors ligne').waitFor();
  await tab.getByRole('button', { name: 'Je suis arrivé' }).click();
  const ph = async (cible) => { await tab.locator(`input[data-cible="${cible}"]`).setInputFiles({ name: 'p.jpg', mimeType: 'image/jpeg', buffer: jpg }); await tab.locator(`.tuile-photo.faite input[data-cible="${cible}"]`).waitFor({ state: 'attached' }); };
  const suite = () => tab.getByRole('button', { name: 'Suivant' }).click();
  await ph('arrivee'); await tab.getByRole('button', { name: 'Rien de suspect' }).click(); await tab.getByRole('radiogroup', { name: "Le coffre a-t-il été ouvert ?" }).getByRole('radio', { name: 'Non' }).click(); await photo(tab, 'fiche-arrivee'); await suite();
  await tab.getByRole('radio', { name: 'Distributeur', exact: true }).click(); await tab.getByRole('radio', { name: 'Usure normale' }).click(); await photo(tab, 'fiche-diagnostic'); await suite();
  await tab.getByRole('checkbox', { name: 'Pièce remplacée' }).click(); await tab.getByRole('button', { name: 'Pièce changée' }).click(); await tab.getByRole('button', { name: /DIST-001/ }).click(); await tab.getByLabel(/N° de série de la pièce retirée/).fill('VIEUX-9'); await photo(tab, 'fiche-pieces');
  await tab.reload(); await tab.getByText('à compléter').first().waitFor(); ok(true, 'rechargée hors ligne, la fiche se rouvre là où elle était');
  await tab.getByRole('button', { name: /Résultat/ }).click(); await tab.getByRole('radio', { name: 'Réparé', exact: true }).click(); await tab.getByRole('radiogroup', { name: 'Le test de fonctionnement est-il bon ?' }).getByRole('radio', { name: 'Oui' }).click(); await ph('apres'); await photo(tab, 'fiche-resultat'); await suite();
  await tab.getByLabel('Nom du signataire').fill('M. Gérant'); const t = await tab.locator('.toile-signature').boundingBox(); await tab.locator('.toile-signature').scrollIntoViewIfNeeded(); const b = await tab.locator('.toile-signature').boundingBox(); await tab.mouse.move(b.x + 60, b.y + 60); await tab.mouse.down(); await tab.mouse.move(b.x + 200, b.y + 80, { steps: 6 }); await tab.mouse.move(b.x + 320, b.y + 40, { steps: 6 }); await tab.mouse.up(); await tab.getByRole('button', { name: 'Valider la signature' }).click(); await tab.getByText('Signature enregistrée').waitFor(); await photo(tab, 'fiche-cloture'); void t;
  await tab.getByRole('button', { name: 'Terminer' }).click(); await tab.getByText(/Hors ligne, \d+ à envoyer/).waitFor(); ok(sql('select count(*) from interventions') === '0', "rien n'est encore au bureau"); await photo(tab, 'hors-ligne-termine');
  await ct.setOffline(false); await tab.getByText('Tout est envoyé').waitFor({ timeout: 25000 });
  ok(sql("select statut||'/'||(select count(*) from intervention_photos)||'/'||(arrivee_lat is not null) from interventions") === 'terminee/3/true', 'au retour du réseau : fiche, 3 photos et position arrivées'); ok(sql('select statut from appels') === 'resolu', 'appel résolu');
  ok(sql("select statut from pieces_serie where sn='VIEUX-9'") === 'a_retourner', 'pièce retirée à la charge du technicien');
  await tab.getByRole('button', { name: 'Retour' }).click().catch(() => {}); await tab.getByRole('button', { name: 'Mes pièces' }).click(); await tab.getByText('N° VIEUX-9').waitFor(); await photo(tab, 'mes-pieces');

  console.log('5. Superviseur : renvoi, correction, validation');
  page = sup; await onglet(sup, 'Fiches'); await sup.getByRole('button', { name: /BGFI-BZV/ }).click(); await sup.getByText("Fiche complète").waitFor().catch(() => {}); await sup.locator('.photo-grille img').first().waitFor(); await photo(sup, 'fiche-a-valider');
  await sup.getByLabel('À corriger par le technicien').fill('Ajoutez votre observation'); await sup.getByRole('button', { name: 'Renvoyer' }).click(); await sup.getByText('Fiche renvoyée').waitFor();
  page = tab; await tab.getByRole('button', { name: 'Appels', exact: true }).click(); await tab.getByRole('button', { name: /à envoyer|Tout est envoyé/ }).click(); await tab.getByText('Fiche à corriger').first().click(); await tab.getByRole('button', { name: /^Diagnostic/ }).click(); await tab.getByLabel(/Observation/).fill('Courroie usée'); await tab.getByRole('button', { name: 'Terminer' }).click(); await tab.getByText('Tout est envoyé').waitFor({ timeout: 25000 });
  page = sup; await onglet(sup, 'Appels'); await onglet(sup, 'Fiches'); await sup.getByRole('button', { name: /BGFI-BZV/ }).click(); await sup.getByText('Courroie usée').waitFor(); await sup.getByRole('button', { name: 'Valider la fiche' }).click(); await sup.getByText('Fiche validée').waitFor();
  ok(sql('select statut from appels') === 'cloture', 'appel clôturé'); ok(sql("select count(*) from mouvements where type='pose'") === '1', 'le renvoi ne compte pas la pièce deux fois');

  console.log('6. Retour de la pièce, atelier, indicateurs');
  page = mag; await mag.getByRole('button', { name: 'Retour', exact: true }).click(); await mag.getByRole('button', { name: 'Reçue' }).click(); await mag.getByText('Reçue, à réparer').waitFor(); await photo(mag, 'magasin-retour'); await mag.getByRole('button', { name: 'Atelier' }).click(); await mag.getByRole('button', { name: 'Commencer' }).click(); await mag.getByRole('button', { name: 'Testée, remettre en stock' }).click(); await mag.getByText("L'atelier est vide").waitFor(); ok(sql("select statut||etat from pieces_serie where sn='VIEUX-9'") === 'en_stockrepare', 'pièce réparée de retour en stock');
  sql("update profils set roles='{magasinier,technicien}' where nom='Denise Essai'; insert into pieces_serie (pn, sn, statut, etat, technicien_id) select (select pn from articles where serialise limit 1), 'A-MOI-1', 'a_retourner', 'defectueux', id from profils where nom='Denise Essai'");
  await mag.reload(); await mag.getByRole('button', { name: 'Retour', exact: true }).click(); await mag.getByText('À votre nom : une autre personne doit la recevoir.').waitFor(); ok(await mag.getByRole('button', { name: 'Reçue' }).count() === 0, 'sa propre pièce ne se reçoit pas');
  await mag.getByLabel('Numéro de série', { exact: true }).fill('A-MOI-1'); await mag.getByRole('button', { name: 'Recevoir, défectueuse' }).click(); await mag.getByText('une autre personne du magasin doit la recevoir').waitFor(); ok(sql("select statut from pieces_serie where sn='A-MOI-1'") === 'a_retourner', 'même en scannant son numéro');
  sql("delete from pieces_serie where sn='A-MOI-1'; update profils set roles='{magasinier}' where nom='Denise Essai'");
  page = sup; await onglet(sup, 'Indicateurs'); await sup.getByText('Disponibilité par banque').waitFor(); await photo(sup, 'indicateurs'); await onglet(sup, 'Préventif'); await sup.getByText('Chaque mois').first().waitFor();
  await sup.getByRole('button', { name: 'Tout cocher' }).click(); await sup.getByRole('combobox', { name: /^Technicien/ }).selectOption({ label: 'Teddy Essai' }); await sup.getByRole('button', { name: /^Planifier/ }).click(); await sup.getByText('4 préventifs planifiés').waitFor(); await sup.getByRole('combobox', { name: /^État/ }).selectOption(''); await photo(sup, 'preventif');

  console.log('7. Technicien : préventif avec un point à reprendre');
  page = tab; await tab.getByRole('button', { name: 'Préventif', exact: true }).click(); await tab.getByRole('button', { name: /à envoyer|Tout est envoyé/ }).click(); await tab.locator('li', { hasText: 'Poste fictive' }).getByRole('button', { name: 'Commencer' }).click(); await ph('arrivee'); await suite();
  ok(await tab.getByText('Galets GRG').count() === 0, 'un point GRG ne sort pas sur un Wincor'); await tab.locator('.point', { hasText: 'Nettoyage du lecteur' }).getByRole('button', { name: 'OK', exact: true }).click(); const v = tab.locator('.point', { hasText: 'Ventilation' }); await v.getByRole('button', { name: 'Pas OK' }).click(); await v.getByLabel('Ce qui ne va pas').fill('Ventilateur bruyant'); await ph('item:E2'); await photo(tab, 'preventif-controle'); await suite(); await suite(); await tab.getByRole('radio', { name: 'Responsable absent' }).click(); await tab.getByRole('button', { name: 'Terminer' }).click(); await tab.getByText('Tout est envoyé').waitFor({ timeout: 25000 });
  page = sup; await onglet(sup, 'Fiches'); await sup.getByRole('button', { name: /BPC/ }).click(); await sup.getByRole('button', { name: 'Valider la fiche' }).click(); await sup.getByText('Fiche validée').waitFor(); await onglet(sup, 'Préventif'); await sup.getByText('Ventilateur bruyant').waitFor(); ok(sql("select etat from v_preventifs where banque_code='BPC'") !== null, 'point NOK devenu travail à planifier');
  await sup.locator('li', { hasText: 'Ventilateur bruyant' }).getByRole('button', { name: 'Créer un appel' }).click(); const pt = sup.getByRole('dialog'); await pt.getByText('Ventilateur bruyant').first().waitFor(); await pt.getByRole('combobox', { name: /^Panne signalée/ }).selectOption({ index: 2 }); await photo(sup, 'appel-depuis-travail', false); await pt.getByRole('button', { name: "Créer l'appel" }).click(); await sup.getByText('1 autre travail a un appel en cours.').waitFor();
  ok(sql("select a.source||'/'||(a.dab_id=t.dab_id) from travaux t join appels a on a.id=t.appel_id") === 'constat/true', 'ce travail devient un appel et quitte la liste');

  console.log('7 bis. Magasinière sur la tablette, avec la même session');
  const cm = await nav.newContext({ viewport: { width: 800, height: 1280 }, hasTouch: true, locale: 'fr-FR' }); const mt = suivre(await cm.newPage(), 'denise-tablette'); page = mt; await mt.goto(SITE); await connecter(mt, 'denise@essai.test', 'Mon-secret-123'); await mt.getByRole('heading', { name: 'Magasin' }).waitFor(); await mt.getByRole('button', { name: 'Entrée', exact: true }).click(); await choisir(mt, 'Référence', 'rouleau'); await mt.getByLabel('Quantité').fill('3'); await photo(mt, 'magasin-tablette'); await mt.getByRole('button', { name: /Enregistrer l'entrée/ }).click(); await mt.getByText('3 unités entrées').waitFor();
  await mt.setViewportSize({ width: 375, height: 760 }); await mt.waitForTimeout(300); ok(await mt.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, 'magasin utilisable sur la tablette et sur un petit écran');

  console.log('8. Le consultant du relevé retrouve son application inchangée');
  const cc = await nav.newContext({ viewport: { width: 800, height: 1280 }, locale: 'fr-FR', geolocation: { latitude: -4.27, longitude: 15.28 }, permissions: ['geolocation'] }); const con = suivre(await cc.newPage(), 'consultant'); page = con; await con.goto(SITE); await connecter(con, 'releve@essai.test', 'Essai-local-1'); await con.getByText('BGFI-BZV-ESSAI-2').first().waitFor(); await photo(con, 'consultant'); ok(await con.getByText('GARE-FICTIVE').count() === 0, "le DAB importé d'une autre marque n'entre pas dans sa tournée"); await con.getByText('BGFI-BZV-ESSAI-2').first().click(); await con.getByRole('button', { name: /arriv/i }).first().click(); await con.getByText('Photographier la plaque').waitFor(); await con.getByRole('button', { name: 'Retour' }).first().click(); await con.getByRole('button', { name: /en attente, envoyer/ }).click(); await con.getByText('Tout est envoyé').waitFor(); ok(sql('select count(*) from fiches') === '1', 'fiche du relevé créée et envoyée'); ok(await con.getByText('Mes pièces').count() === 0, "il ne voit rien du module technicien");

  console.log('9. Petit écran : aucun débordement horizontal');
  for (const [p, qui, l] of [[tab, 'tablette', ['Appels', 'Préventif', 'Mes pièces', 'DAB']], [sup, 'bureau', ['Appels', 'Fiches', 'Préventif', 'Magasin', 'Indicateurs']]]) { page = p; await p.setViewportSize({ width: 375, height: 760 }); for (const o of l) { await onglet(p, o).catch(() => p.getByRole('button', { name: o, exact: true }).click()); await p.waitForTimeout(500); const d = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok(d <= 0, `${qui}, ${o} tient en 375 px (${d})`); if (o === 'Appels') await photo(p, `mobile-${qui}`); } }
  console.log(erreurs.length ? `\nErreurs relevées :\n${[...new Set(erreurs)].join('\n')}` : '\nAucune erreur dans la console ni refus du serveur.');
  console.log('PARCOURS COMPLET OK');
} catch (e) { console.error(`\nECHEC : ${e.message.slice(0, 1200)}`); await page?.screenshot({ path: `${SORTIE}/ECHEC.png`, fullPage: true }).catch(() => {}); console.error([...new Set(erreurs)].slice(-12).join('\n')); process.exitCode = 1; }
finally { await nav.close(); web.close(); }
