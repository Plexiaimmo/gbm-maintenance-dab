import { useState } from 'react';
import { enCours, gestion, messageErreur } from './api';
import { genererMotDePasse, ROLES, statutUtilisateur, texteDesactivation, type Role } from './modele';
import { RolesACocher, type Utilisateur } from './Utilisateurs';

type Confirmation = { texte: string; bouton: string; action: () => Promise<void> } | null;

export function FicheUtilisateur({ u, moi, ferme, recharger }: { u: Utilisateur; moi: string; ferme: () => void; recharger: () => Promise<void> }) {
  const [roles, setRoles] = useState<Role[]>(u.roles);
  const [message, setMessage] = useState('');
  const [erreur, setErreur] = useState('');
  const [encours, setEncours] = useState(false);
  const [confirmation, setConfirmation] = useState<Confirmation>(null);
  // Mot de passe provisoire proposé : affiché une seule fois, jamais conservé ailleurs.
  const [nouveauMdp, setNouveauMdp] = useState<string | null>(null);
  const statut = statutUtilisateur(u, new Date());
  const changeRoles = roles.length !== u.roles.length || ROLES.some((r) => roles.includes(r) !== u.roles.includes(r));

  // Exécute une action, recharge la liste ; les refus du serveur sont montrés tels quels.
  async function lancer(f: () => Promise<string | void>) {
    setEncours(true); setErreur(''); setMessage(''); setConfirmation(null);
    try {
      const m = await f();
      await recharger();
      if (m) setMessage(m);
    } catch (e) { setErreur(messageErreur(e)); } finally { setEncours(false); }
  }

  const demanderDesactivation = () => lancer(async () => {
    const n = await enCours(u.id);
    setConfirmation({
      texte: texteDesactivation(u.nom, u.roles, n.fiches) + (n.appels || n.pieces ? ` À son nom : ${n.appels} appel(s) ouvert(s) et ${n.pieces} pièce(s). Réattribuez-les avant.` : ''),
      bouton: 'Désactiver',
      action: () => lancer(async () => { await gestion({ action: 'desactiver', id: u.id }); return 'Compte désactivé.'; }),
    });
  });

  return (
    <section className="bloc-utilisateur fiche-utilisateur" aria-label={`Fiche de ${u.nom}`}>
      <div className="ligne entete">
        <h2>{u.nom}</h2>
        <button className="secondaire petit" onClick={ferme}>Fermer</button>
      </div>
      <p>{u.email ?? '—'} · <span className={`statut ${statut.ton}`}>{statut.libelle}</span></p>

      <RolesACocher valeur={roles} change={setRoles} desactive={encours} />
      <button disabled={encours || !changeRoles || roles.length === 0}
        onClick={() => void lancer(async () => { await gestion({ action: 'roles', id: u.id, roles }); return 'Rôles enregistrés.'; })}>
        Enregistrer les rôles
      </button>

      <div className="ligne actions">
        {u.actif
          ? <button className="secondaire" disabled={encours} onClick={() => void demanderDesactivation()}>Désactiver</button>
          : <button className="secondaire" disabled={encours}
            onClick={() => void lancer(async () => { await gestion({ action: 'reactiver', id: u.id }); return 'Compte réactivé.'; })}>Réactiver</button>}
        <button className="secondaire" disabled={encours}
          onClick={() => setConfirmation({
            texte: `Définir un nouveau mot de passe provisoire pour ${u.nom} ? L'ancien mot de passe ne fonctionnera plus.`,
            bouton: 'Définir le mot de passe',
            action: () => lancer(async () => {
              const mdp = genererMotDePasse();
              await gestion({ action: 'mot_de_passe', id: u.id, mot_de_passe: mdp });
              setNouveauMdp(mdp);
            }),
          })}>Nouveau mot de passe provisoire</button>
        <button className="danger" disabled={encours}
          onClick={() => setConfirmation({
            texte: `Tablette perdue ou volée : le compte de ${u.nom} sera désactivé et toutes ses sessions seront coupées. Tout ce que la tablette n'a pas encore envoyé sera perdu.`,
            bouton: 'Couper les sessions',
            action: () => lancer(async () => { await gestion({ action: 'tablette_perdue', id: u.id }); return 'Sessions coupées.'; }),
          })}>Tablette perdue ou volée</button>
        {!u.a_des_donnees && u.id !== moi && (
          <button className="danger" disabled={encours}
            onClick={() => setConfirmation({
              texte: `Supprimer définitivement le compte de ${u.nom} ? Cette action est irréversible.`,
              bouton: 'Supprimer',
              action: () => lancer(async () => { await gestion({ action: 'supprimer', id: u.id }); ferme(); }),
            })}>Supprimer</button>
        )}
      </div>

      {confirmation && (
        <div className="confirmation" role="alertdialog" aria-label="Confirmation">
          <p>{confirmation.texte}</p>
          <div className="ligne">
            <button className="danger" disabled={encours} onClick={() => void confirmation.action()}>{confirmation.bouton}</button>
            <button className="secondaire" onClick={() => setConfirmation(null)}>Annuler</button>
          </div>
        </div>
      )}
      {nouveauMdp && (
        <div className="confirmation" aria-live="polite">
          <p>Nouveau mot de passe provisoire de {u.nom}. Il ne sera plus affiché : notez-le ou transmettez-le maintenant.</p>
          <p className="mdp-provisoire" data-testid="mdp-provisoire">{nouveauMdp}</p>
          <button className="secondaire" onClick={() => setNouveauMdp(null)}>Terminé</button>
        </div>
      )}
      {message && <p role="status">{message}</p>}
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
    </section>
  );
}
