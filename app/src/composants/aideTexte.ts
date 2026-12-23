/** Mise en forme minimale du guide du consultant (titres, paragraphes, listes sur deux niveaux, gras). */
export type Bloc =
  | { type: 'titre'; niveau: number; texte: string }
  | { type: 'para'; texte: string }
  | { type: 'liste'; ordonnee: boolean; items: { texte: string; sous: string[] }[] };

const PUCE = /^(\s*)(\d+\.|-)\s+(.*)$/;

export function blocsGuide(md: string): Bloc[] {
  const blocs: Bloc[] = [];
  for (const ligne of md.split('\n')) {
    if (!ligne.trim()) continue;
    const t = ligne.match(/^(#+)\s+(.*)$/);
    if (t) { blocs.push({ type: 'titre', niveau: t[1].length, texte: t[2] }); continue; }
    const p = ligne.match(PUCE);
    if (p) {
      const dernier = blocs.at(-1);
      if (p[1].length >= 2 && dernier?.type === 'liste' && dernier.items.length) { dernier.items.at(-1)!.sous.push(p[3]); continue; }
      const ordonnee = p[2] !== '-';
      if (dernier?.type === 'liste' && dernier.ordonnee === ordonnee) dernier.items.push({ texte: p[3], sous: [] });
      else blocs.push({ type: 'liste', ordonnee, items: [{ texte: p[3], sous: [] }] });
      continue;
    }
    blocs.push({ type: 'para', texte: ligne.trim() });
  }
  return blocs;
}

export function morceaux(texte: string): { gras: boolean; texte: string }[] {
  return texte.split(/\*\*(.+?)\*\*/).map((t, i) => ({ gras: i % 2 === 1, texte: t })).filter((m) => m.texte);
}
