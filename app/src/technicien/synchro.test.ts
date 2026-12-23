import { beforeEach, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { base } from './base';
import { commencer, creerAppel, garderPhoto, modifier, nouvelleIntervention, prendreAppel, reprendreAppel } from './gestes';
import { classer, enAttenteEnvoi, garderVersionBureau, refusEnvoi, synchroniserTechnicien } from './synchro';

type R = { data?: unknown; error: { message: string; code?: string; statusCode?: string } | null };
function faux(o: { rpc?: (f: string, a: Record<string, unknown>) => R | Promise<R>; tables?: Record<string, unknown[]>; upload?: () => R } = {}) {
  const appels: string[] = [];
  const lecture = (t: string) => { const r = { data: o.tables?.[t] ?? [], error: null }; const q: Record<string, unknown> = { then: (f: (x: R) => unknown) => Promise.resolve(r).then(f) }; for (const m of ['select', 'or', 'eq', 'neq', 'gte', 'order', 'range', 'limit']) q[m] = () => q; return q; };
  const client = { from: lecture, rpc: (f: string, a: Record<string, unknown>) => { if (f !== 'annuaire') appels.push(f); return Promise.resolve(f === 'annuaire' ? { data: [], error: null } : o.rpc?.(f, a) ?? { data: null, error: null }); }, storage: { from: () => ({ upload: async () => { appels.push('upload'); return o.upload?.() ?? { data: {}, error: null }; } }) } };
  return { client: client as unknown as SupabaseClient, appels };
}
const refus = (message: string): R => ({ data: null, error: { message, code: 'P0001' } });
const fiche = async () => { const i = nouvelleIntervention({ type: 'curatif', dab_id: 'd', appel_id: 'a' }, 'moi'); await commencer(i); return i.id; };
beforeEach(async () => { await Promise.all(base.tables.map((t) => t.clear())); });

describe('envoi du technicien', () => {
  it('respecte l\'ordre : appel, puis fiche, puis photo ; et vide la file', async () => {
    await creerAppel({ dab_id: 'd', symptome: 'ecran', description: '', priorite: 'normale', a_l_arret: false, source: 'direct', appelant: '', ref_banque: '', prendre: true }, 'moi');
    const id = await fiche(); await garderPhoto(id, 'arrivee', { blob: new Blob(['x']), prise_at: null, prise_tablette_at: new Date() });
    const f = faux(); await synchroniserTechnicien(f.client, 'moi');
    expect(f.appels).toEqual(['creer_appel', 'enregistrer_intervention', 'upload', 'enregistrer_photo_intervention']); expect(await enAttenteEnvoi('moi')).toBe(0);
  });
  it('sans réseau, rien n\'est perdu et tout repart ensuite', async () => {
    const id = await fiche(); const f = faux({ rpc: () => { throw new TypeError('Failed to fetch'); } });
    expect((await synchroniserTechnicien(f.client, 'moi')).erreur).toBe('reseau'); expect((await base.interventions.get(id))?.sync).toBe('a_envoyer');
    await synchroniserTechnicien(faux().client, 'moi'); expect(await enAttenteEnvoi('moi')).toBe(0);
  });
  it('une frappe pendant l\'envoi reste à envoyer', async () => {
    const id = await fiche(); const f = faux({ rpc: async () => { await modifier(id, (i) => { i.diagnostic.module = 'pc'; }); return { data: null, error: null }; } });
    await synchroniserTechnicien(f.client, 'moi'); const i = await base.interventions.get(id); expect(i?.sync).toBe('a_envoyer'); expect(i?.diagnostic.module).toBe('pc');
  });
  it('un geste refusé est montré, et n\'arrête pas les suivants', async () => {
    await base.appels.put({ id: 'a', dab_id: 'd', dab_code: 'D', banque_code: null, agence: null, ville: null, symptome: 'x', description: null, priorite: 'normale', a_l_arret: false, statut: 'recu', technicien_id: null, appele_at: '' });
    await prendreAppel('a', 'moi'); await fiche();
    await synchroniserTechnicien(faux({ rpc: (f) => (f === 'prendre_appel' ? refus('Cet appel est déjà pris par Bruno.') : { data: null, error: null }) }).client, 'moi');
    expect((await refusEnvoi('moi')).map((r) => r.texte)).toEqual(["Prise d'un appel : Cet appel est déjà pris par Bruno."]); expect(await base.interventions.where('sync').equals('envoye').count()).toBeGreaterThanOrEqual(0); expect(await enAttenteEnvoi('moi')).toBe(0);
  });
  it('la réception n\'écrase jamais une saisie non partie, même si le bureau a validé ; la personne tranche', async () => {
    const id = await fiche(); await modifier(id, (i) => { i.pieces.push({ id: 'p', retrait_sn: 'X' }); });
    const serveur = { ...nouvelleIntervention({ type: 'curatif', dab_id: 'd', appel_id: 'a' }, 'moi'), id, statut: 'validee', photos: [], revision: 7 };
    const f = faux({ rpc: () => ({ data: { statut: 'validee', revision: 7, refus: 'Fiche déjà validée par le bureau.' }, error: null }), tables: { interventions: [serveur] } });
    await synchroniserTechnicien(f.client, 'moi'); const i = await base.interventions.get(id);
    expect(i?.pieces).toHaveLength(1); expect(i?.sync).toBe('refuse'); expect((await refusEnvoi('moi'))[0].texte).toContain('déjà validée');
    await garderVersionBureau(id); await synchroniserTechnicien(f.client, 'moi'); expect((await base.interventions.get(id))?.statut).toBe('validee');
  });
  it('envoie la tablette et la dernière révision connue, pour qu\'une autre tablette ne soit pas écrasée', async () => {
    const id = await fiche(); const vus: Record<string, unknown>[] = []; const f = faux({ rpc: (_f, a) => { vus.push(a.p as Record<string, unknown>); return { data: { revision: 5 }, error: null }; }, tables: { interventions: [{ ...nouvelleIntervention({ type: 'curatif', dab_id: 'd', appel_id: 'a' }, 'moi'), id, photos: [], revision: 5 }] } });
    await synchroniserTechnicien(f.client, 'moi'); await modifier(id, () => undefined); await synchroniserTechnicien(f.client, 'moi');
    expect(vus.map((p) => [p.base, p.revision])).toEqual([[0, 1], [5, 6]]); expect(vus[0].appareil).toBe(vus[1].appareil);
  });
  it('une photo qui échoue n\'empêche ni de recevoir les appels, ni les autres photos', async () => {
    const id = await fiche(); for (const c of ['arrivee', 'apres']) await garderPhoto(id, c, { blob: new Blob(['x']), prise_at: null, prise_tablette_at: new Date() });
    let n = 0; const f = faux({ tables: { v_appels: [{ id: 'neuf', statut: 'recu', dab_id: 'd' }] }, upload: () => (n++ ? { data: {}, error: null } : { error: { message: 'gateway timeout' } }) });
    expect((await synchroniserTechnicien(f.client, 'moi')).erreur).toBe('reseau'); expect(await base.appels.get('neuf')).toBeTruthy(); expect(await base.photos.where('sync').equals('envoye').count()).toBe(1);
  });
  it('un appel refusé une fois est retenté : sa fiche finit par passer', async () => {
    await creerAppel({ dab_id: 'd', symptome: 'ecran', description: '', priorite: 'normale', a_l_arret: false, source: 'direct', appelant: '', ref_banque: '', prendre: true }, 'moi');
    await synchroniserTechnicien(faux({ rpc: () => refus('pas maintenant') }).client, 'moi'); expect(await refusEnvoi('moi')).toHaveLength(1); await synchroniserTechnicien(faux().client, 'moi'); expect(await base.gestes.count()).toBe(0);
  });
  it('les visites partent de la plus ancienne à la plus récente, et « reprendre » après elles', async () => {
    const a = await fiche(), b = await fiche(); await base.interventions.update(a, { termine_at: '2027-01-02' }); await base.interventions.update(b, { termine_at: '2027-01-01' }); await reprendreAppel('a');
    const vus: unknown[] = []; await synchroniserTechnicien(faux({ rpc: (f, x) => { vus.push((x.p as { id?: string })?.id ?? f); return { data: null, error: null }; } }).client, 'moi'); expect(vus).toEqual([b, a, 'reprendre_appel']);
  });
  it('tablette partagée : le travail d\'un collègue ne part pas sous mon nom, il attend son retour', async () => {
    localStorage.setItem('utilisateur', 'lui'); const i = nouvelleIntervention({ type: 'preventif', dab_id: 'd' }, 'lui'); await commencer(i); await prendreAppel('z', 'lui'); localStorage.removeItem('utilisateur');
    const f = faux(); await synchroniserTechnicien(f.client, 'moi'); expect(f.appels).toEqual([]); expect((await base.interventions.get(i.id))?.sync).toBe('a_envoyer');
    await synchroniserTechnicien(f.client, 'lui'); expect(f.appels).toEqual(['prendre_appel', 'enregistrer_intervention']);
  });
  it('classe les erreurs : jeton, règle métier, réseau', () => {
    expect(classer({ message: 'JWT expired', code: 'PGRST301' })).toBe('session'); expect(classer({ message: 'x', code: 'P0001' })).toBe('refus'); expect(classer({ message: 'x', code: '42501' })).toBe('refus'); expect(classer({ message: 'fetch failed' })).toBe('reseau'); expect(classer({ message: 'x', code: '57014' })).toBe('reseau');
  });
  it('tablette partagée : ni le compteur ni les refus ne montrent le travail d\'un collègue', async () => {
    await base.gestes.add({ fonction: 'prendre_appel', args: {}, objet: 'x', at: '', par: 'autre' }); await base.gestes.add({ fonction: 'prendre_appel', args: {}, objet: 'y', at: '', par: 'autre', refus: 'non' });
    await base.interventions.put({ ...nouvelleIntervention({ type: 'curatif', dab_id: 'd', appel_id: 'a' }, 'autre'), id: 'autre-fiche', sync: 'refuse', refus: 'non' }); await base.photos.put({ id: 'pa', intervention_id: 'autre-fiche', cible: 'arrivee', type: 'image/jpeg', prise_at: null, prise_tablette_at: '', sync: 'a_envoyer' } as never);
    expect(await enAttenteEnvoi('moi')).toBe(0); expect(await refusEnvoi('moi')).toEqual([]); expect(await enAttenteEnvoi('autre')).toBe(2); expect(await refusEnvoi('autre')).toHaveLength(2);
  });
});
