/** Ce qu'il faut chercher : l'étiquette signalétique du DAB, avec le numéro de série (S/N). Illustration, pas une photo du constructeur. */
export function SchemaPlaque() {
  return (
    <figure className="schema-plaque">
      <svg viewBox="0 0 320 120" role="img" aria-label="Exemple d'étiquette signalétique : nom du modèle, référence, numéro de série S/N et code-barres">
        <rect x="6" y="6" width="308" height="108" rx="10" fill="#fff" stroke="#9aa2ad" strokeWidth="2" />
        <text x="22" y="34" fontSize="15" fontWeight="700" fill="#1b1f24">ProCash 2050xe</text>
        <text x="22" y="56" fontSize="12" fill="#5b6470">Type / P/N : 01750…</text>
        <rect x="16" y="66" width="168" height="26" rx="6" fill="#fff1d6" stroke="#e0a21b" strokeWidth="2" />
        <text x="24" y="84" fontSize="14" fontWeight="700" fill="#8a5a00">S/N : 12345678</text>
        <text x="22" y="106" fontSize="11" fill="#5b6470">230 V ~ 50 Hz</text>
        {[0, 3, 5, 9, 11, 14, 18, 20, 23, 27, 29, 33, 36, 38, 42, 45, 48, 51, 55, 58, 61, 65, 68, 71, 74, 78, 81, 85, 88, 92, 95, 99].map((x) => (
          <rect key={x} x={200 + x} y={30} width={x % 2 ? 2 : 1.2} height={50} fill="#1b1f24" />
        ))}
      </svg>
      <figcaption>Cherchez l'étiquette argentée ou blanche du constructeur : le numéro à relever suit « S/N » ou « Serial No. ». Son emplacement sur le châssis varie selon le modèle ; si elle est introuvable, touchez « Plaque absente ou illisible ».</figcaption>
    </figure>
  );
}
