/** Pictogrammes au trait des modules du DAB, pour repérer un groupe d'un coup d'œil. Décoratifs : le titre voisin porte le sens. */
const TRACES: Record<string, string> = {
  carte: 'M3 7h18v10H3zM3 10h18M6 14h4',
  clavier: 'M5 3h14v18H5zM8 7h2M11 7h2M14 7h2M8 11h2M11 11h2M14 11h2M8 15h2M11 15h2M14 15h2',
  ecran: 'M3 4h18v12H3zM8 20h8M12 16v4',
  billets: 'M3 8h14v9H3zM6 5h15v9M10 12.5a1.5 1.5 0 1 0 0-.01',
  cassette: 'M3 6h18v12H3zM7 10h10M7 14h6',
  imprimante: 'M7 9V3h10v6M5 9h14v8H5zM8 14h8v7H8z',
  pc: 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4',
  serrure: 'M6 11h12v10H6zM8.5 11V7.5a3.5 3.5 0 0 1 7 0V11M12 15v2',
  onduleur: 'M4 7h14v10H4zM18 10h2v4h-2M10 8.5l-2 4h4l-2 4',
  outils: 'M14.5 5.5a4 4 0 0 0-5 5L4 16l4 4 5.5-5.5a4 4 0 0 0 5-5l-2.5 2.5-2.5-.5-.5-2.5z',
  bouclier: 'M12 3l8 3v6c0 4.5-3.5 8-8 9-4.5-1-8-4.5-8-9V6zM9 12l2 2 4-4',
  logiciel: 'M3 5h18v14H3zM7 10l2 2-2 2M12 14h5',
  diagnostic: 'M3 12h4l2-6 4 12 2-6h6',
  personne: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
};

const PAR_MODULE: Record<string, string> = {
  'Lecteur carte': 'carte', 'Lecteur de carte': 'carte', EPP: 'clavier', 'Écran': 'ecran', 'Panneau frontal': 'clavier',
  Distributeur: 'billets', Cassettes: 'cassette', Imprimantes: 'imprimante', PC: 'pc', 'Portes / serrures': 'serrure',
  Onduleur: 'onduleur', 'Généralités': 'outils', 'Sécurité': 'bouclier', Logiciel: 'logiciel', Diagnostic: 'diagnostic',
  'Test final': 'personne',
};

export function PictoModule({ module, taille = 28 }: { module: string; taille?: number }) {
  const d = TRACES[PAR_MODULE[module] ?? 'outils'];
  return (
    <span className="picto" aria-hidden="true">
      <svg viewBox="0 0 24 24" width={taille} height={taille} fill="none" stroke="currentColor" strokeWidth={1.8}
        strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
    </span>
  );
}
