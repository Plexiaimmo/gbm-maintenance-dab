import guide from '../../../docs/guide-consultant.md?raw';
import { blocsGuide, morceaux } from './aideTexte';

const Texte = ({ t }: { t: string }) => <>{morceaux(t).map((m, i) => (m.gras ? <b key={i}>{m.texte}</b> : <span key={i}>{m.texte}</span>))}</>;

/** Le guide du consultant, lisible sur la tablette sans réseau (il est inclus dans l'application). */
export function Aide({ fermer }: { fermer: () => void }) {
  return (
    <div className="aide" role="dialog" aria-modal="true" aria-label="Aide">
      <div className="aide-tete"><h1>Aide</h1><button className="principal" onClick={fermer}>Fermer</button></div>
      <div className="aide-corps">
        {blocsGuide(guide).map((b, i) => {
          if (b.type === 'titre') return b.niveau === 1 ? null : <h2 key={i}><Texte t={b.texte} /></h2>;
          if (b.type === 'para') return <p key={i}><Texte t={b.texte} /></p>;
          const L = b.ordonnee ? 'ol' : 'ul';
          return <L key={i}>{b.items.map((it, j) => (
            <li key={j}><Texte t={it.texte} />{it.sous.length > 0 && <ol>{it.sous.map((s, k) => <li key={k}><Texte t={s} /></li>)}</ol>}</li>
          ))}</L>;
        })}
      </div>
    </div>
  );
}
