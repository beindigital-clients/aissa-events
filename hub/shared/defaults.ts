/** Réglages de départ. Chaque valeur se modifie dans l'écran « Réglages ». */

export const DEFAULT_CLAUSES = [
  { key: "objet", title: "Objet", fixed: true, body: "Aïssa Events fournit les prestations listées dans le devis, à la date et au lieu indiqués. Le devis signé fait partie du contrat." },
  { key: "paiement", title: "Prix et paiement", fixed: true, body: "Un acompte réserve la date. Le solde est dû {{solde_jours}} jours avant l'événement. La date est bloquée à la réception de l'acompte." },
  { key: "annulation", title: "Annulation et report", fixed: false, body: "L'acompte n'est pas remboursable. Il peut être reporté une fois dans les 12 mois, si une date est libre. Le solde versé {{solde_jours}} jours avant n'est plus remboursable. Un cas de force majeure est étudié avec vous." },
  { key: "modifications", title: "Modifications", fixed: false, body: "Toute modification demandée après signature fait l'objet d'un accord écrit. Le nouveau montant est reporté sur le solde." },
  { key: "lieu", title: "Espace Events", fixed: false, body: "Le lieu accueille {{capacite}} personnes au maximum. Un état des lieux est signé à l'arrivée et au départ. Chaque heure supplémentaire est facturée {{heure_sup}}." },
  { key: "caution", title: "Caution et assurance", fixed: false, body: "Une caution de {{caution}} est remise avant l'événement et rendue après l'état des lieux de sortie, moins les dégâts constatés. Vous fournissez une attestation d'assurance responsabilité civile." },
];

export const DEFAULT_CHECKLIST = [
  { key: "acompte", label: "Acompte reçu", offsetDays: -60, who: "Aïssa" },
  { key: "theme", label: "Thème et palette validés", offsetDays: -45, who: "Aïssa" },
  { key: "reservations", label: "Prestataires réservés", offsetDays: -30, who: "Aïssa" },
  { key: "solde", label: "Solde encaissé", offsetDays: -15, who: "Aïssa" },
  { key: "horaires", label: "Horaires confirmés avec les prestataires", offsetDays: -12, who: "Aïssa" },
  { key: "invites", label: "Nombre d'invités définitif", offsetDays: -7, who: "Client" },
  { key: "deroule", label: "Déroulé envoyé à tous", offsetDays: -3, who: "Aïssa" },
  { key: "installation", label: "Décoration installée", offsetDays: -1, who: "Décoration" },
  { key: "merci", label: "Photos envoyées, avis demandé", offsetDays: 1, who: "Aïssa" },
];

export const DEFAULT_RUN = [
  { time: "14:00", label: "Ouverture de l'Espace Events", who: "Aïssa", key: true },
  { time: "14:30", label: "Installation de la décoration", who: "Décoration", key: false },
  { time: "17:00", label: "Arrivée du traiteur", who: "Traiteur", key: false },
  { time: "18:00", label: "Essais son et lumière", who: "Musique", key: false },
  { time: "19:00", label: "Accueil des invités", who: "Aïssa", key: true },
  { time: "20:30", label: "Dîner", who: "Traiteur", key: false },
  { time: "22:00", label: "Gâteau et discours", who: "Musique", key: true },
  { time: "01:00", label: "Fin et rangement", who: "Toute l'équipe", key: false },
];

export const DEFAULT_SETTINGS = {
  companyName: "Aïssa Events",
  address: "35 boulevard de Beaubourg",
  postalCode: "77184",
  city: "Émerainville",
  siret: "",
  vatNumber: "",
  email: "contact@aissaevents.com",
  phone: "",
  website: "https://aissaevents.com",
  legalForm: "",
  iban: "",
  bic: "",
  ownerName: "Aïssa",
  vatMode: "assujetti" as "assujetti" | "franchise",
  vatRateBp: 2000,
  depositPct: 50,
  balanceDays: 15,
  quoteValidityDays: 30,
  cautionCents: 50_000,
  extraHourCents: 10_000,
  capacity: 50,
  fixedCosts: [] as { label: string; monthlyCents: number }[],
  clauses: DEFAULT_CLAUSES,
  checklist: DEFAULT_CHECKLIST,
  run: DEFAULT_RUN,
};
export type Settings = typeof DEFAULT_SETTINGS;
