import { dansTournee } from '../domaine/tournee';
import { doublonSerie } from './detail';
import { supabase } from '../supabase';
import { toutLire } from '../lib/pagination';
import { exigerSession } from './session';
import type { DabSuivi, FicheSuivi, Signal } from './suivi';
import type { ResultatValidation } from './validation';

const verifier = <T,>(r: { data: T | null; error: { message: string } | null }): T => {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
};

export async function chargerSuivi() {
  await exigerSession();
  const [dabs, sites, banques, fiches, signaux] = await Promise.all([
    toutLire((de, a) => supabase.from('dab').select('*').range(de, a)),
    toutLire((de, a) => supabase.from('sites').select('id, nom, banque_id').range(de, a)),
    toutLire((de, a) => supabase.from('banques').select('id, code').range(de, a)),
    toutLire((de, a) => supabase.from('fiches').select('id, dab_id, statut, arrivee_at, depart_at, consultant_id, identification').range(de, a)),
    toutLire((de, a) => supabase.from('v_fiches_signaux').select('*').range(de, a)),
  ]) as [Record<string, string | null>[], Record<string, string>[], Record<string, string>[], FicheSuivi[], Signal[]];
  const d: DabSuivi[] = dabs.filter((x) => dansTournee(x as never, fiches)).map((x) => {
    const s = sites.find((y) => y.id === x.site_id);
    return { id: x.id!, code: x.code!, ville: x.ville, site_id: x.site_id,
      banque: banques.find((b) => b.id === s?.banque_id)?.code ?? x.agence_saisie?.split(' — ')[0] ?? '',
      agence: s?.nom ?? x.agence_saisie?.split(' — ')[1] ?? '', nouveau: x.origine === 'nouveau_a_verifier',
      numero_serie: x.numero_serie ?? null, modele: x.modele ?? null };
  });
  return { dabs: d, fiches, signaux };
}

export async function chargerDetail(id: string) {
  await exigerSession();
  const fiche = verifier(await supabase.from('fiches').select('*').eq('id', id).single()) as Record<string, any>;
  const [reponses, etats, pieces, photos, historique, signal, dab, items] = await Promise.all([
    supabase.from('reponses_checklist').select('*').eq('fiche_id', id).then(verifier),
    supabase.from('etats_modules').select('*').eq('fiche_id', id).then(verifier),
    supabase.from('pieces_a_prevoir').select('*').eq('fiche_id', id).then(verifier),
    supabase.from('photos').select('*').eq('fiche_id', id).then(verifier),
    supabase.from('historique_fiches').select('*').eq('fiche_id', id).order('at').then(verifier),
    supabase.from('v_fiches_signaux').select('*').eq('fiche_id', id).maybeSingle().then(verifier),
    supabase.from('dab').select('*, sites(nom, lat, lng, banques(code))').eq('id', fiche.dab_id).single().then(verifier),
    supabase.from('checklist_items').select('id, libelle, module, ordre, obligatoire, photo_requise, commentaire_requis, modele, actif').order('ordre').then(verifier),
  ]) as any[];
  const chemins = (photos as { storage_path: string }[]).map((p) => p.storage_path);
  // pour repérer un n° de série déjà porté par un autre DAB (base ou relevé)
  const [urls, tousDab, autresFiches] = await Promise.all([
    chemins.length ? supabase.storage.from('photos').createSignedUrls(chemins, 3600).then(verifier) : Promise.resolve([]),
    supabase.from('dab').select('id, code, numero_serie').then(verifier),
    supabase.from('fiches').select('dab_id, statut, identification').neq('id', id).then(verifier),
  ]) as [{ path: string; signedUrl: string }[], any[], any[]];
  const doublon = doublonSerie(fiche.identification?.numero_serie, fiche.dab_id, tousDab, autresFiches);
  return { fiche, reponses, etats, pieces, historique, signal, dab, items, doublon,
    photos: (photos as any[]).map((p) => ({ ...p, url: urls.find((u) => u.path === p.storage_path)?.signedUrl })) };
}

export async function valider(id: string, appliquer: boolean): Promise<ResultatValidation | null> {
  const { data, error } = await supabase.rpc('valider_fiche', { p_id: id, appliquer_corrections: appliquer });
  if (error) throw new Error(error.message);
  return (data as ResultatValidation | null) ?? null;
}

export async function renvoyer(id: string, motif: string) {
  const { error } = await supabase.rpc('renvoyer_fiche', { p_id: id, motif });
  if (error) throw new Error(error.message);
}

/** Rassemble toutes les fiches pour l'export Excel. */
export async function chargerExport() {
  const { dabs, fiches, signaux } = await chargerSuivi();
  const [completes, reponses, etats, pieces, articles, items, photos] = await Promise.all([
    toutLire((de, a) => supabase.from('fiches').select('*').range(de, a)),
    toutLire((de, a) => supabase.from('reponses_checklist').select('*').range(de, a)),
    toutLire((de, a) => supabase.from('etats_modules').select('*').range(de, a)),
    toutLire((de, a) => supabase.from('pieces_a_prevoir').select('*').range(de, a)),
    toutLire((de, a) => supabase.from('articles').select('pn, designation').range(de, a)),
    toutLire((de, a) => supabase.from('checklist_items').select('id, libelle, obligatoire, photo_requise, commentaire_requis, modele, actif, module, ordre').range(de, a)),
    // photos reçues : pour savoir si une fiche « à valider » est complète côté serveur
    toutLire((de, a) => supabase.from('photos').select('fiche_id, cible').range(de, a)),
  ]) as any[];
  return {
    fiches: (completes as any[]).map((f) => {
      const d = dabs.find((x) => x.id === f.dab_id); const s = signaux.find((x) => x.fiche_id === f.id);
      return { ...f, dab_code: d?.code ?? '', banque: d?.banque ?? '', agence: d?.agence ?? '', ville: d?.ville ?? null, nouveau: !!d?.nouveau,
        douteux: !!s?.douteux, raisons: s?.raisons ?? [], sans_signature: !!f.sans_signature,
        sn_base: d?.numero_serie ?? null, modele_base: d?.modele ?? null };
    }),
    reponses: (reponses as any[]).map((r) => ({ ...r, libelle: (items as any[]).find((i) => i.id === r.item_id)?.libelle ?? r.item_id })),
    etats, pieces, articles, items, photos, dabsBase: dabs.map((x) => ({ code: x.code, numero_serie: x.numero_serie ?? null })), _nb: fiches.length,
  };
}

/** Tout ce qu'il faut à l'écran de suivi : fiches complètes, refus d'envoi, alertes déjà traitées, réglages, dernière activité. */
export async function chargerTableauDeBord() {
  const [d, suivi, refus, traitees, params, derniereFiche, dernierePhoto, demandes] = await Promise.all([
    chargerExport(), chargerSuivi(),
    supabase.from('refus_sync').select('id, table_nom, cle, motif, at, fiche_id').order('at').then(verifier),
    supabase.from('alertes_traitees').select('cle').then(verifier),
    supabase.from('parametres').select('cle, valeur').then(verifier),
    // seules les fiches en cours ou rendues bougent par la tablette (une validation ou un renvoi de l'admin aussi changent maj_at)
    supabase.from('fiches').select('maj_at').in('statut', ['brouillon', 'terminee']).order('maj_at', { ascending: false }).limit(1).then(verifier),
    supabase.from('photos').select('recu_at').order('recu_at', { ascending: false }).limit(1).then(verifier),
    supabase.from('demandes_fiche').select('id, fiche_id, motif, at, traitee_at').is('traitee_at', null).then(verifier),
  ]) as [Awaited<ReturnType<typeof chargerExport>>, Awaited<ReturnType<typeof chargerSuivi>>, any[], { cle: string }[], { cle: string; valeur: string }[], any[], any[], any[]];
  const dates = [derniereFiche[0]?.maj_at, dernierePhoto[0]?.recu_at].filter(Boolean) as string[];
  return { donnees: d, suivi, refus, demandes, traitees: new Set(traitees.map((t) => t.cle)), params,
    derniereActivite: dates.length ? dates.sort().at(-1)! : null };
}

/** Marque une alerte comme traitée : elle ne revient plus. */
export async function traiterAlerte(cle: string) {
  const { error } = await supabase.from('alertes_traitees').upsert([{ cle }], { onConflict: 'cle' });
  if (error) throw new Error(error.message);
}
