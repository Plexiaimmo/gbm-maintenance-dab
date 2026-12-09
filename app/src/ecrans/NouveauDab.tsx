import { useMemo, useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../local/db';
import { normaliserSN } from '../domaine/sn';
import { codeDab, nomVille, normaliserAgence, VILLES_PRINCIPALES } from '../domaine/codeDab';
import { Champ, ChoixOuAutre } from './parties/Commun';
import { vibrer } from '../lib/tactile';
import { LogoBanque } from '../composants/Logos';
import { dabsNonReleves } from '../domaine/doublons';

const MARQUES = ['Wincor Nixdorf', 'Diebold Nixdorf', 'NCR', 'Hyosung', 'GRG'];
const MODELES = ['CINEO C2550', 'ProCash 280', 'ProCash 2050xe', 'ProCash 2100xe', 'ProCash 2250xe', 'ProCash 285', 'CINEO C4060'];
const AUTRE = '__autre__';

/** Ajout d'un DAB absent de la liste : tout se fait au doigt, le code est calculé (BANQUE-VILLE-AGENCE-N). */
export function NouveauDab({ codeInitial, consultantId, cree, annuler, existant }: {
  codeInitial?: string; consultantId: string; cree: (id: string) => void; annuler: () => void; existant: (dabId: string) => void }) {
  const banques = useLiveQuery(() => db.banques.toArray(), []) ?? [];
  const sites = useLiveQuery(() => db.sites.toArray(), []) ?? [];
  const dabs = useLiveQuery(() => db.dab.toArray(), []) ?? [];
  const fiches = useLiveQuery(() => db.fiches.toArray(), []) ?? [];
  const [banque, setBanque] = useState('');
  const [banqueAutre, setBanqueAutre] = useState('');
  const [villeChoix, setVilleChoix] = useState('Brazzaville');
  const [villeAutre, setVilleAutre] = useState('');
  const [agence, setAgence] = useState('');
  const [agenceAutre, setAgenceAutre] = useState('');
  const [v, setV] = useState({ marque: 'Wincor Nixdorf', modele: '', sn: '', codeBanque: (codeInitial ?? '').toUpperCase() });
  const [erreur, setErreur] = useState('');
  const [aucunDeCeux, setAucunDeCeux] = useState(false);

  const villesProposees = useMemo(() => [...new Set([...VILLES_PRINCIPALES, ...dabs.map((d) => d.ville ?? '').filter(Boolean)])], [dabs]);
  const ville = villeChoix === AUTRE ? nomVille(villeAutre, villesProposees) : villeChoix;
  const codeBq = banque === AUTRE ? normaliserAgence(banqueAutre).replace(/-/g, '').slice(0, 8) : banque;
  const banqueId = banques.find((b) => b.code === banque)?.id;
  // Agences connues pour cette banque et cette ville : celles de la liste, puis celles déjà saisies sur le terrain.
  const agences = useMemo(() => {
    const connues = sites.filter((s) => s.banque_id === banqueId && s.ville === ville).map((s) => ({ nom: s.nom, siteId: s.id as string | null }));
    for (const d of dabs) {
      const [bq, ag] = (d.agence_saisie ?? '').split(' — ');
      if (bq === codeBq && d.ville === ville && ag && !connues.some((c) => normaliserAgence(c.nom) === normaliserAgence(ag))) connues.push({ nom: ag, siteId: null });
    }
    return connues.sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  }, [sites, dabs, banqueId, codeBq, ville]);
  const nomAgence = agence === AUTRE ? agenceAutre.trim() : agence;
  const site = agences.find((a) => a.nom === agence);
  const code = codeDab(codeBq, ville, nomAgence, dabs.map((d) => d.code));
  // Avant de créer un DAB, ceux de cette agence qui sont dans la liste et pas encore relevés : souvent le même, sous un autre code.
  const candidats = dabsNonReleves(site?.siteId, dabs, fiches);
  const confirmerNouveau = candidats.length > 0 && !aucunDeCeux;

  async function envoyer(e: FormEvent) {
    e.preventDefault();
    if (!code) { setErreur('Choisissez la banque, la ville et l’agence : le code se calcule tout seul.'); return; }
    if (confirmerNouveau) { setErreur('Vérifiez d’abord si le DAB devant vous est l’un de ceux de la liste ci-dessus.'); return; }
    const id = crypto.randomUUID();
    await db.dab.put({ id, code, site_id: site?.siteId ?? null, marque: v.marque, modele: v.modele.trim() || 'À vérifier', numero_serie: normaliserSN(v.sn),
      ville, origine: 'nouveau_a_verifier', cree_par: consultantId, agence_saisie: `${codeBq} — ${nomAgence}`,
      code_banque: v.codeBanque.trim().toUpperCase() || null, sync: 'a_envoyer' });
    cree(id);
  }

  const pastille = (actif: boolean, texte: string, choisir: () => void, logo?: string) => (
    <button key={texte} type="button" className={actif ? 'pastille-choix actif' : 'pastille-choix'} onClick={() => { vibrer(); setErreur(''); choisir(); }}>
      {logo && <LogoBanque code={logo} taille={30} />}{texte}</button>
  );

  return (
    <form className="page" onSubmit={envoyer}>
      <h1>Nouveau DAB</h1>
      <p className="consigne">Touchez vos choix : le code du DAB est calculé automatiquement. Il sera marqué « nouveau, à vérifier ».</p>

      <div className="champ">
        <p className="champ-libelle">Banque</p>
        <div className="pastilles" role="radiogroup" aria-label="Banque">
          {banques.filter((b) => b.code !== 'TEST').map((b) => pastille(banque === b.code, b.code, () => { setBanque(b.code); setAgence(''); }, b.code))}
          {pastille(banque === AUTRE, 'Autre banque', () => { setBanque(AUTRE); setAgence(''); })}
        </div>
        {banque === AUTRE && <Champ libelle="Sigle de la banque" aide="2 à 8 lettres, par exemple LCB (au-delà, seules les 8 premières sont gardées)" clavier="sn" valeur={banqueAutre} enregistrer={setBanqueAutre} />}
      </div>

      <div className="champ">
        <p className="champ-libelle">Ville</p>
        <div className="pastilles" role="radiogroup" aria-label="Ville">
          {villesProposees.map((x) => pastille(villeChoix === x, x, () => { setVilleChoix(x); setAgence(''); }))}
          {pastille(villeChoix === AUTRE, 'Autre ville', () => { setVilleChoix(AUTRE); setAgence(''); })}
        </div>
        {villeChoix === AUTRE && <Champ libelle="Nom de la ville ou de la localité" aide="Par exemple Mossaka, Kintélé" valeur={villeAutre} enregistrer={setVilleAutre} />}
      </div>

      {codeBq && (
        <div className="champ">
          <p className="champ-libelle">Agence</p>
          <div className="pastilles" role="radiogroup" aria-label="Agence">
            {agences.map((a) => pastille(agence === a.nom, a.nom, () => { setAgence(a.nom); setAucunDeCeux(false); }))}
            {pastille(agence === AUTRE, agences.length ? 'Autre agence' : 'Saisir l’agence', () => { setAgence(AUTRE); setAucunDeCeux(false); })}
          </div>
          {agence === AUTRE && <Champ libelle="Nom de l’agence ou du lieu" aide="Par exemple Poto-Poto, Aéroport, Total Mpila" valeur={agenceAutre} enregistrer={setAgenceAutre} />}
        </div>
      )}

      {candidats.length > 0 && (
        <div className="bandeau-info attention dab-existants" role="group" aria-label="DAB déjà dans la liste">
          <p><b>Cette agence a déjà {candidats.length} DAB dans la liste, pas encore relevé{candidats.length > 1 ? 's' : ''}.</b> Le code de la liste
            peut être différent de l’étiquette sur la machine : si le DAB devant vous est {candidats.length > 1 ? 'l’un d’eux' : 'celui-ci'}, touchez-le pour commencer sa fiche.</p>
          <div className="pastilles">
            {candidats.map((d) => (
              <button key={d.id} type="button" className="pastille-choix" onClick={() => { vibrer(); existant(d.id); }}>
                {d.code}{d.numero_serie ? <small> · n° {d.numero_serie}</small> : null}
              </button>
            ))}
          </div>
          <button type="button" aria-pressed={aucunDeCeux} className={aucunDeCeux ? 'pastille-choix actif' : 'pastille-choix'}
            onClick={() => { vibrer(); setAucunDeCeux(!aucunDeCeux); setErreur(''); }}>
            Aucun de ceux-là : je crée un nouveau DAB</button>
        </div>
      )}

      <div className={code ? 'code-calcule' : 'code-calcule vide'} aria-live="polite">
        <small>Code attribué</small>
        <strong>{code || 'Choisissez la banque, la ville et l’agence'}</strong>
      </div>

      <ChoixOuAutre libelle="Marque" options={MARQUES} valeur={v.marque} enregistrer={(x) => setV({ ...v, marque: x })} />
      <ChoixOuAutre libelle="Modèle" options={MODELES} valeur={v.modele} enregistrer={(x) => setV({ ...v, modele: x })} />
      <Champ libelle="Numéro de série" aide="si la plaque est lisible" clavier="sn" valeur={v.sn} enregistrer={(x) => setV({ ...v, sn: x })} />
      <Champ libelle="Code de la banque" aide="facultatif : tel qu’il est collé sur le DAB, s’il y en a un" clavier="sn" valeur={v.codeBanque}
        enregistrer={(x) => setV({ ...v, codeBanque: x })} />

      {erreur && <p className="erreur">{erreur}</p>}
      <div className="ligne"><button type="button" onClick={annuler}>Annuler</button><button className="principal" disabled={!code || confirmerNouveau}>Créer et commencer</button></div>
    </form>
  );
}
