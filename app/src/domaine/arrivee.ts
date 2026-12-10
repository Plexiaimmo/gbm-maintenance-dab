export interface Arrivee {
  at: string; lat?: number; lng?: number; precision?: number; gps_at?: string; gps_motif?: 'indisponible' | 'refuse';
}

/** Enregistre l'arrivée : l'heure toujours, la position si le GPS répond dans le délai. Ne bloque jamais. */
export async function enregistrerArrivee(
  pos: () => Promise<GeolocationPosition>, maintenant: () => Date, delaiMs = 30000,
): Promise<Arrivee> {
  const at = maintenant().toISOString();
  const delai = new Promise<never>((_, rej) => setTimeout(() => rej({ code: 3 }), delaiMs));
  try {
    const p = await Promise.race([pos(), delai]);
    return { at, lat: p.coords.latitude, lng: p.coords.longitude, precision: p.coords.accuracy,
      gps_at: new Date(p.timestamp).toISOString() };
  } catch (e) {
    return { at, gps_motif: (e as { code?: number })?.code === 1 ? 'refuse' : 'indisponible' };
  }
}

/** Lecture GPS du navigateur, haute précision. */
export const positionNavigateur = () => new Promise<GeolocationPosition>((ok, ko) =>
  navigator.geolocation.getCurrentPosition(ok, ko, { enableHighAccuracy: true, timeout: 30000, maximumAge: 0 }));

/** Précision exigée pour une position obtenue pendant la visite (le contrôle de distance au site tolère 300 m). */
export const PRECISION_RATTRAPAGE_M = 100;

/** Position obtenue pendant la visite, quand l'arrivée n'en a pas eu (agence sans réseau) : retenue si elle est assez précise
 *  et prise APRÈS l'arrivée (une position plus ancienne peut venir du DAB précédent). */
/** Au-delà, la tablette n'est plus forcément à l'agence (fiche reprise le lendemain, trajet vers l'agence suivante). */
export const FENETRE_RATTRAPAGE_MIN = 90;

export const positionRetenue = (p: GeolocationPosition, arriveeAt: string) =>
  p.coords.accuracy <= PRECISION_RATTRAPAGE_M && p.timestamp >= Date.parse(arriveeAt)
  && p.timestamp <= Date.parse(arriveeAt) + FENETRE_RATTRAPAGE_MIN * 60000;

/** Suit la position tant qu'aucune n'est retenue ; s'arrête à la première retenue, à la fin de la fenêtre de rattrapage
 *  (la puce GPS ne tourne pas des heures sur l'unique tablette) ou à l'appel de la fonction rendue. */
export function suivrePosition(arriveeAt: string, retenir: (p: GeolocationPosition) => void): () => void {
  if (!navigator.geolocation?.watchPosition) return () => undefined;
  const reste = Date.parse(arriveeAt) + FENETRE_RATTRAPAGE_MIN * 60000 - Date.now();
  if (reste <= 0) return () => undefined;
  let fini = false;
  const arreter = () => { if (!fini) { fini = true; navigator.geolocation.clearWatch(id); clearTimeout(minuteur); } };
  const id = navigator.geolocation.watchPosition((p) => {
    if (fini || !positionRetenue(p, arriveeAt)) return;
    arreter(); retenir(p);
  }, () => undefined, { enableHighAccuracy: true, maximumAge: 0 });
  const minuteur = setTimeout(arreter, reste);
  return arreter;
}
