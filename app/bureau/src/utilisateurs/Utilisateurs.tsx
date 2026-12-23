import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { gestion, messageErreur } from './api';
import { genererMotDePasse, libelleRole, ROLES, statutUtilisateur, type Role } from './modele';
import { FicheUtilisateur } from './FicheUtilisateur';

export type Utilisateur = {
  id: string; nom: string; email: string | null; roles: Role[]; actif: boolean;
  desactive_le: string | null; revoque_le: string | null; derniere_connexion: string | null; a_des_donnees: boolean;
};

const dateConnexion = (s: string | null) => {
  if (!s) return 'Jamais';
  const d = new Date(s);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
};

export function RolesACocher({ valeur, change, desactive }: { valeur: Role[]; change: (r: Role[]) => void; desactive?: boolean }) {
  return (
    <fieldset className="roles-cases" disabled={desactive}>
      <legend>Rôles</legend>
      {ROLES.map((r) => (
        <label key={r} className="case">
          <input type="checkbox" checked={valeur.includes(r)}
            onChange={(e) => change(e.target.checked ? ROLES.filter((x) => x === r || valeur.includes(x)) : valeur.filter((x) => x !== r))} />
          {libelleRole(r)}
        </label>
      ))}
    </fieldset>
  );
}

function Ajout({ annuler, cree }: { annuler: () => void; cree: () => void }) {
  const [nom, setNom] = useState('');
  const [email, setEmail] = useState('');
  const [roles, setRoles] = useState<Role[]>([]);
  const [mdp, setMdp] = useState(() => genererMotDePasse());
  const [erreur, setErreur] = useState('');
  const [encours, setEncours] = useState(false);
  // Le mot de passe n'est gardé que le temps de l'affichage ; jamais stocké ailleurs.
  const [resultat, setResultat] = useState<{ nom: string; email: string; mdp: string } | null>(null);

  async function envoyer(e: FormEvent) {
    e.preventDefault();
    if (roles.length === 0) { setErreur('Choisissez au moins un rôle.'); return; }
    setEncours(true); setErreur('');
    try {
      await gestion<{ id: string }>({ action: 'creer', nom: nom.trim(), email: email.trim(), roles, mot_de_passe: mdp });
      setResultat({ nom: nom.trim(), email: email.trim(), mdp });
      cree();
    } catch (err) { setErreur(messageErreur(err)); } finally { setEncours(false); }
  }

  if (resultat) {
    return (
      <section className="bloc-utilisateur" aria-live="polite">
        <h2>Personne ajoutée</h2>
        <p>{resultat.nom} ({resultat.email}) peut se connecter avec ce mot de passe provisoire. Il ne sera plus affiché : notez-le ou transmettez-le maintenant. La personne devra en choisir un nouveau à sa première connexion.</p>
        <p className="mdp-provisoire" data-testid="mdp-provisoire">{resultat.mdp}</p>
        <button onClick={() => { setResultat(null); annuler(); }}>Terminé</button>
      </section>
    );
  }

  return (
    <form className="bloc-utilisateur" onSubmit={envoyer}>
      <h2>Ajouter une personne</h2>
      <label>Nom<input value={nom} onChange={(e) => setNom(e.target.value)} required /></label>
      <label>Adresse e-mail<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
      <RolesACocher valeur={roles} change={setRoles} />
      <label>Mot de passe provisoire (10 caractères minimum)
        <span className="ligne">
          <input value={mdp} onChange={(e) => setMdp(e.target.value)} autoComplete="off" required minLength={10} />
          <button type="button" className="secondaire petit" onClick={() => setMdp(genererMotDePasse())}>Proposer un autre</button>
        </span>
      </label>
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      <div className="ligne">
        <button disabled={encours}>{encours ? 'Création…' : 'Créer le compte'}</button>
        <button type="button" className="secondaire" onClick={annuler}>Annuler</button>
      </div>
    </form>
  );
}

export function Utilisateurs({ moi }: { moi: string }) {
  const [liste, setListe] = useState<Utilisateur[] | null>(null);
  const [erreur, setErreur] = useState('');
  const [ajout, setAjout] = useState(false);
  const [choisi, setChoisi] = useState<string | null>(null);

  const charger = useCallback(async () => {
    try {
      const r = await gestion<{ utilisateurs: Utilisateur[] }>({ action: 'lister' });
      setListe(r.utilisateurs); setErreur('');
    } catch (e) { setErreur(messageErreur(e)); }
  }, []);
  useEffect(() => { void charger(); }, [charger]);

  const selection = liste?.find((u) => u.id === choisi) ?? null;
  const maintenant = new Date();

  return (
    <div className="page utilisateurs">
      <div className="ligne entete">
        <h1>Utilisateurs</h1>
        {!ajout && <button onClick={() => { setAjout(true); setChoisi(null); }}>Ajouter une personne</button>}
      </div>
      {erreur && <p className="erreur" role="alert">{erreur} <button className="petit secondaire" onClick={() => void charger()}>Réessayer</button></p>}
      {ajout && <Ajout annuler={() => setAjout(false)} cree={() => void charger()} />}
      {!liste && !erreur && <p>Chargement…</p>}
      {liste && (
        <table className="tableau">
          <thead><tr><th>Nom</th><th>E-mail</th><th>Rôles</th><th>Statut</th><th>Dernière connexion</th></tr></thead>
          <tbody>
            {liste.map((u) => {
              const s = statutUtilisateur(u, maintenant);
              return (
                <tr key={u.id} className={`cliquable${u.id === choisi ? ' choisi' : ''}`} onClick={() => { setChoisi(u.id); setAjout(false); }}>
                  <td><button className="lien" onClick={(e) => { e.stopPropagation(); setChoisi(u.id); setAjout(false); }}>{u.nom}</button></td>
                  <td>{u.email ?? '—'}</td>
                  <td>{u.roles.map(libelleRole).join(', ')}</td>
                  <td><span className={`statut ${s.ton}`}>{s.libelle}</span></td>
                  <td>{dateConnexion(u.derniere_connexion)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {selection && (
        <FicheUtilisateur key={selection.id} u={selection} moi={moi} ferme={() => setChoisi(null)} recharger={charger} />
      )}
    </div>
  );
}
