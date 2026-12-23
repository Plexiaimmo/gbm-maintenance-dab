import { useEffect, useRef, useState } from 'react';

type Detecteur = { detect(s: HTMLVideoElement): Promise<{ rawValue: string }[]> };
type Fabrique = { new (o?: { formats?: string[] }): Detecteur; getSupportedFormats?(): Promise<string[]> };
const fabrique = () => (window as unknown as { BarcodeDetector?: Fabrique }).BarcodeDetector;

/** Lecture d'un code-barres ou d'un QR à la caméra. Sans caméra ni lecteur, il reste la saisie à la main. */
export function Scanner({ titre, lu, fermer }: { titre: string; lu: (code: string) => void; fermer: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [message, setMessage] = useState('');
  const [main, setMain] = useState('');
  const rappel = useRef(lu);
  useEffect(() => { rappel.current = lu; }, [lu]);
  useEffect(() => {
    let flux: MediaStream | null = null, fini = false, minuterie = 0;
    void (async () => {
      const F = fabrique();
      if (!F || !navigator.mediaDevices?.getUserMedia) { setMessage('Cet appareil ne lit pas les codes à la caméra. Tapez le numéro.'); return; }
      try {
        flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 } } });
        if (fini || !video.current) { flux.getTracks().forEach((t) => t.stop()); return; }
        video.current.srcObject = flux;
        await video.current.play();
        const d = new F();
        const chercher = async () => {
          if (fini || !video.current) return;
          const r = await d.detect(video.current).catch(() => []);
          if (r[0]?.rawValue && !fini) { fini = true; navigator.vibrate?.(60); rappel.current(r[0].rawValue.trim()); return; }
          minuterie = window.setTimeout(() => void chercher(), 160);
        };
        void chercher();
      } catch { setMessage('La caméra est refusée ou occupée. Tapez le numéro.'); }
    })();
    return () => { fini = true; clearTimeout(minuterie); flux?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return (
    <div className="scanner" role="dialog" aria-modal="true" aria-label={titre}>
      <p className="scanner-titre">{titre}</p>
      {message ? <p className="scanner-message">{message}</p> : <video ref={video} playsInline muted />}
      <form onSubmit={(e) => { e.preventDefault(); if (main.trim()) lu(main.trim()); }}>
        <input aria-label="Numéro tapé à la main" placeholder="Ou tapez le numéro" value={main} onChange={(e) => setMain(e.target.value)} autoCapitalize="characters" autoCorrect="off" />
        <button className="secondaire" disabled={!main.trim()}>Valider</button>
      </form>
      <button type="button" className="large" onClick={fermer}>Annuler</button>
    </div>
  );
}

/** Champ numéro avec bouton de lecture à la caméra. */
export function ChampScan({ libelle, valeur, change, aide }: { libelle: string; valeur: string; change: (v: string) => void; aide?: string }) {
  const [ouvert, setOuvert] = useState(false);
  // Texte local pendant la frappe : la base locale répond en différé et ferait sauter le curseur.
  const [v, setV] = useState(valeur); const enCours = useRef(false);
  useEffect(() => { if (!enCours.current) setV(valeur); }, [valeur]);
  const maj = (x: string) => { setV(x); change(x); };
  return (
    <div className="champ">
      <label className="champ-libelle">{libelle}{aide && <span className="champ-aide">{aide}</span>}
        <input value={v} onFocus={() => { enCours.current = true; }} onBlur={() => { enCours.current = false; setV(valeur); }} onChange={(e) => maj(e.target.value)} autoCapitalize="characters" autoCorrect="off" spellCheck={false} />
      </label>
      <button type="button" className="secondaire bouton-scan" onClick={() => setOuvert(true)}>Lire avec la caméra</button>
      {ouvert && <Scanner titre={libelle} lu={(c) => { maj(c); setOuvert(false); }} fermer={() => setOuvert(false)} />}
    </div>
  );
}
