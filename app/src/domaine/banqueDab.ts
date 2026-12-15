/** Banque et agence d'un DAB : celles de son agence dans la base, sinon celles saisies sur place (« BGFI — Vega »). */
export function banqueEtAgence(
  d: { site_id?: string | null; agence_saisie?: string | null },
  sites: { id: string; nom: string; banque_id?: string | null }[],
  banques: { id: string; code: string }[],
): { banque: string; agence: string } {
  const s = sites.find((x) => x.id === d.site_id);
  const b = banques.find((x) => x.id === s?.banque_id);
  const [bqSaisie, agSaisie] = (d.agence_saisie ?? '').split(' — ');
  return { banque: b?.code ?? bqSaisie?.trim() ?? '', agence: s?.nom ?? agSaisie?.trim() ?? bqSaisie?.trim() ?? '' };
}
