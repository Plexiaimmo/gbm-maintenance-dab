import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../../src/supabase';
import { avecDelaiMax, messageConnexion } from '../../src/local/connexion';
import { chargerExport } from '../../src/admin/donnees';
import { Suivi } from '../../src/ecrans/admin/Suivi';
import { Synthese } from '../../src/ecrans/admin/Synthese';
import { FicheDetail } from '../../src/ecrans/admin/FicheDetail';
import { ONGLETS_EXPLOITATION, accesBureau, ongletsBureau, profilARecharger, type OngletBureau } from './acces';
import { Connexion } from './Connexion';
import { NouveauMotDePasse } from './NouveauMotDePasse';
import { Utilisateurs } from './utilisateurs/Utilisateurs';
import { Journal } from './journal/Journal';
import { alerteQuotas } from './quotas';
import { Alertes } from './exploitation/Alertes';

const Exploitation = lazy(() => import('./exploitation/Exploitation'));

const MSG_INACTIF = 'Ce compte est désactivé. Adressez-vous à un administrateur.';
const MSG_TABLETTE = "Votre compte s'utilise sur la tablette (application Terrain).";
// Le Terrain est publié un niveau au-dessus du Bureau (…/gbm-maintenance-dab/ et …/gbm-maintenance-dab/bureau/).
const ADRESSE_TERRAIN = '../';

type Profil = { nom: string; roles: string[]; actif: boolean; mdp_provisoire: boolean };
type Etat =
  | { t: 'chargement' }
  | { t: 'connexion'; message: string }
  | { t: 'erreur'; message: string }
  | { t: 'refus'; nom: string }
  | { t: 'inactif' }
  | { t: 'mdp'; profil: Profil }
  | { t: 'ok'; profil: Profil };
type Ecran = { nom: OngletBureau } | { nom: 'detail'; ficheId: string };

const LIBELLES: Record<OngletBureau, string> = { appels: 'Appels', fiches: 'Fiches', preventif: 'Préventif', stock: 'Magasin', indicateurs: 'Indicateurs', referentiel: 'Référentiel', suivi: 'Relevé Wincor', synthese: 'Constats', utilisateurs: 'Utilisateurs', journal: 'Journal' };

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [etat, setEtat] = useState<Etat>({ t: 'chargement' });
  const [message, setMessage] = useState('');
  const [ecran, setEcran] = useState<Ecran>({ nom: 'appels' });
  const [depuisSynthese, setDepuisSynthese] = useState(false);
  const [fileValidation, setFileValidation] = useState<string[]>([]);
  const [alerte, setAlerte] = useState<string | null>(null);
  // Numéro de la dernière lecture de profil : une lecture plus ancienne ne doit rien écraser.
  const numeroLecture = useRef(0);
  const idCharge = useRef<string | null>(null);
  const sessionRef = useRef<Session | null>(null);
  sessionRef.current = session ?? null;
  const idUtilisateur = session === undefined ? undefined : (session?.user.id ?? null);

  useEffect(() => {
    void supabase.auth.getSession().then(({ data }) => setSession(data.session)).catch(() => setSession(null));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  // Déconnexion de ce navigateur seulement (scope 'local') : jamais des autres sessions de la personne (sa tablette).
  // Le Bureau a sa propre clé de session (client-supabase.ts) : la session du Terrain, même ouverte dans ce
  // navigateur, n'est pas touchée non plus.
  const deconnecter = useCallback(async (msg = '') => {
    setMessage(msg);
    await supabase.auth.signOut({ scope: 'local' });
    setEtat({ t: 'connexion', message: msg });
  }, []);

  const lireProfil = useCallback(async (s: Session) => {
    const mien = ++numeroLecture.current;
    const perime = () => mien !== numeroLecture.current;
    setEtat({ t: 'chargement' });
    try {
      const { data, error } = await avecDelaiMax(Promise.resolve(
        supabase.from('profils').select('nom, roles, actif, mdp_provisoire').eq('id', s.user.id).single()));
      if (perime()) return;
      if (error || !data) { setEtat({ t: 'erreur', message: messageConnexion(error as { status?: number } | null, navigator.onLine) }); return; }
      const profil: Profil = { nom: data.nom ?? '', roles: data.roles ?? [], actif: !!data.actif, mdp_provisoire: !!data.mdp_provisoire };
      // Compte désactivé : message seulement, sans déconnexion automatique (rien ne doit écourter un délai de grâce).
      if (!profil.actif) { setEtat({ t: 'inactif' }); return; }
      if (!accesBureau(profil.roles)) { setEtat({ t: 'refus', nom: profil.nom }); return; }
      setMessage('');
      setEtat(profil.mdp_provisoire ? { t: 'mdp', profil } : { t: 'ok', profil });
      setEcran((e) => (e.nom === 'detail' ? e : { nom: ongletsBureau(profil.roles)[0] ?? 'suivi' }));
    } catch (e) {
      if (perime()) return;
      setEtat({ t: 'erreur', message: messageConnexion(e as { status?: number }, navigator.onLine) });
    }
  }, []);

  useEffect(() => {
    if (idUtilisateur === undefined) return;
    if (!idUtilisateur) { numeroLecture.current++; idCharge.current = null; setEtat((e) => (e.t === 'connexion' ? e : { t: 'connexion', message })); return; }
    // Seul un changement d'utilisateur relit le profil (pas le renouvellement du jeton, ni le retour sur l'onglet).
    if (sessionRef.current && profilARecharger(idCharge.current, idUtilisateur)) { idCharge.current = idUtilisateur; void lireProfil(sessionRef.current); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idUtilisateur, lireProfil]);

  const estAdmin = etat.t === 'ok' && etat.profil.roles.includes('admin');
  useEffect(() => {
    setAlerte(null);
    if (!estAdmin) return;
    let annule = false;
    // Une panne de quotas() n'affiche rien et ne bloque jamais le Bureau.
    void Promise.resolve(supabase.rpc('quotas')).then(({ data, error }) => {
      if (annule || error || !data) return;
      const q = (Array.isArray(data) ? data[0] : data) as { base_octets?: number; photos_octets?: number } | null;
      if (q && typeof q.base_octets === 'number' && typeof q.photos_octets === 'number') setAlerte(alerteQuotas({ base_octets: q.base_octets, photos_octets: q.photos_octets }));
    }, () => {});
    return () => { annule = true; };
  }, [estAdmin, idUtilisateur]);

  if (etat.t === 'chargement') return <p className="bureau-centre">Chargement…</p>;
  if (etat.t === 'connexion') return <Connexion message={etat.message} />;
  if (etat.t === 'erreur') {
    return (
      <div className="bureau-centre">
        <p className="erreur">{etat.message}</p>
        <button onClick={() => session && void lireProfil(session)}>Réessayer</button>{' '}
        <button className="secondaire" onClick={() => void deconnecter()}>Se déconnecter</button>
      </div>
    );
  }
  if (etat.t === 'refus') {
    return (
      <div className="bureau-centre">
        <p>{MSG_TABLETTE}</p>
        <div className="actions">
          <a className="bouton-principal" href={ADRESSE_TERRAIN}>Ouvrir l'application Terrain</a>
          <button className="secondaire" onClick={() => void deconnecter()}>Se déconnecter du Bureau</button>
        </div>
      </div>
    );
  }
  if (etat.t === 'inactif') {
    return (
      <div className="bureau-centre">
        <p className="erreur" role="alert">{MSG_INACTIF}</p>
        <div className="actions">
          <button className="secondaire" onClick={() => void deconnecter()}>Se déconnecter du Bureau</button>
        </div>
      </div>
    );
  }
  if (etat.t === 'mdp') {
    return <NouveauMotDePasse termine={() => { numeroLecture.current++; setEtat({ t: 'ok', profil: { ...etat.profil, mdp_provisoire: false } }); }} deconnecter={() => void deconnecter()} />;
  }

  const { profil } = etat;
  const onglets = ongletsBureau(profil.roles);
  const admin = profil.roles.includes('admin');
  const ongletActif: OngletBureau | null = ecran.nom === 'detail' ? (depuisSynthese ? 'synthese' : 'suivi') : ecran.nom;

  return (
    <div className="bureau">
      <header className="bureau-barre">
        <span className="bureau-titre">GBM Bureau</span>
        <nav className="bureau-onglets" aria-label="Sections">
          {onglets.map((o) => (
            <button key={o} className={o === ongletActif ? 'actif' : ''} aria-current={o === ongletActif ? 'page' : undefined}
              onClick={() => { setDepuisSynthese(false); setEcran({ nom: o }); window.scrollTo(0, 0); }}>{LIBELLES[o]}</button>
          ))}
        </nav>
        <Alertes />
        <span className="bureau-utilisateur">{profil.nom}</span>
        <button className="petit" onClick={() => void deconnecter()}>Déconnexion</button>
      </header>
      {alerte && (
        <div className="bureau-alerte" role="alert">
          {alerte.split('\n').map((t) => <p key={t}>{t}</p>)}
        </div>
      )}
      <main className="bureau-contenu">
        {(ONGLETS_EXPLOITATION as readonly string[]).includes(ecran.nom) && ecran.nom !== 'detail' && onglets.includes(ecran.nom) && session && <Suspense fallback={<p>Chargement…</p>}><Exploitation onglet={ecran.nom} moi={session.user.id} roles={profil.roles} /></Suspense>}
        {ecran.nom === 'suivi' && onglets.includes('suivi') && (
          <Suivi
            ouvrir={(ficheId, file) => { setDepuisSynthese(false); setFileValidation(file ?? []); setEcran({ nom: 'detail', ficheId }); }}
            synthese={() => setEcran({ nom: 'synthese' })}
            exporter={async () => {
              const [{ construireClasseur }, XLSX, d] = await Promise.all([import('../../src/admin/export'), import('xlsx'), chargerExport()]);
              XLSX.writeFile(construireClasseur(d), `releve-wincor-${new Date().toISOString().slice(0, 10)}.xlsx`);
            }} />
        )}
        {ecran.nom === 'synthese' && onglets.includes('synthese') && (
          <Synthese ouvrir={(ficheId) => { setDepuisSynthese(true); setEcran({ nom: 'detail', ficheId }); }} retour={() => setEcran({ nom: 'suivi' })} />
        )}
        {ecran.nom === 'detail' && (
          <FicheDetail key={ecran.ficheId} ficheId={ecran.ficheId} admin={admin}
            retourLibelle={depuisSynthese ? '← Constats' : '← Suivi'}
            retour={() => setEcran({ nom: depuisSynthese ? 'synthese' : 'suivi' })}
            {...(fileValidation.includes(ecran.ficheId) ? (() => {
              const autres = fileValidation.filter((x) => x !== ecran.ficheId);
              return { reste: autres.length, suivante: () => { setFileValidation(autres); setEcran(autres.length ? { nom: 'detail', ficheId: autres[0] } : { nom: 'suivi' }); } };
            })() : {})} />
        )}
        {ecran.nom === 'utilisateurs' && onglets.includes('utilisateurs') && session && <Utilisateurs moi={session.user.id} />}
        {ecran.nom === 'journal' && onglets.includes('journal') && <Journal />}
      </main>
    </div>
  );
}
