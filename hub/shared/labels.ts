/** Libellés affichés, et ton de la pastille qui les porte. Une seule source pour toute l'application. */

export type Tone = "neutral" | "info" | "success" | "warning" | "danger" | "accent";
export type Label = { label: string; tone: Tone };

export const EVENT_TYPES = ["Mariage", "Henné", "Baptême", "Anniversaire", "Baby shower", "Fête privée", "Séminaire", "Afterwork", "Fête d'entreprise", "Location seule", "Autre"] as const;
export const PRO_TYPES: readonly string[] = ["Séminaire", "Afterwork", "Fête d'entreprise"];

export const REQUEST_STATUS = {
  nouveau: { label: "À traiter", tone: "warning" },
  repondu: { label: "Répondu", tone: "neutral" },
  visite: { label: "Visite proposée", tone: "info" },
  devis: { label: "Devis envoyé", tone: "accent" },
  gagne: { label: "Signé", tone: "success" },
  perdu: { label: "Sans suite", tone: "neutral" },
} as const satisfies Record<string, Label>;
export type RequestStatus = keyof typeof REQUEST_STATUS;

export const REQUEST_SOURCE: Record<string, string> = {
  site: "Formulaire du site",
  entreprise: "Formulaire entreprises",
  whatsapp: "WhatsApp",
  calendly: "Calendly",
  telephone: "Téléphone",
  manuel: "Ajoutée à la main",
};

export const QUOTE_STATUS = {
  brouillon: { label: "Brouillon", tone: "neutral" },
  envoye: { label: "Envoyé", tone: "info" },
  signe: { label: "Signé", tone: "success" },
  refuse: { label: "Refusé", tone: "danger" },
  annule: { label: "Annulé", tone: "neutral" },
} as const satisfies Record<string, Label>;
export type QuoteStatus = keyof typeof QUOTE_STATUS;

export const INVOICE_KIND: Record<string, string> = { acompte: "Acompte", solde: "Solde", complement: "Complément", avoir: "Avoir" };
export const INVOICE_STATUS = {
  prevue: { label: "À venir", tone: "neutral" },
  emise: { label: "Émise", tone: "info" },
  payee: { label: "Payée", tone: "success" },
  annulee: { label: "Annulée", tone: "neutral" },
} as const satisfies Record<string, Label>;
export type InvoiceStatus = keyof typeof INVOICE_STATUS;
/** Une facture émise dont l'échéance est passée est en retard : cet état se calcule, il ne s'enregistre pas. */
export const invoiceLabel = (i: { status: InvoiceStatus; dueOn: string; kind: string }, today: string): Label =>
  i.status === "emise" && i.kind !== "avoir" && i.dueOn < today ? { label: "En retard", tone: "danger" } : i.status === "payee" && i.kind === "avoir" ? { label: "Remboursé", tone: "success" } : i.status === "annulee" && i.kind === "avoir" ? { label: "Déduit", tone: "neutral" } : INVOICE_STATUS[i.status];

export const EVENT_STATUS = {
  option: { label: "En option", tone: "warning" },
  confirme: { label: "Confirmé", tone: "success" },
  termine: { label: "Terminé", tone: "neutral" },
  annule: { label: "Annulé", tone: "danger" },
} as const satisfies Record<string, Label>;
export type EventStatus = keyof typeof EVENT_STATUS;

export const AMENDMENT_STATUS = {
  brouillon: { label: "Brouillon", tone: "neutral" },
  envoye: { label: "En attente d'accord", tone: "info" },
  accepte: { label: "Acceptée", tone: "success" },
  refuse: { label: "Refusée", tone: "danger" },
  annule: { label: "Retirée", tone: "neutral" },
} as const satisfies Record<string, Label>;

/** Étapes d'une commande à un prestataire, dans l'ordre, avec l'action qui mène à la suivante. */
export const ORDER_STEPS = ["a_envoyer", "envoyee", "confirmee", "facture", "payee"] as const;
export const ORDER_STATUS = {
  a_envoyer: { label: "À envoyer", tone: "warning", next: "Envoyer" },
  envoyee: { label: "Envoyée", tone: "info", next: "Confirmer" },
  confirmee: { label: "Confirmée", tone: "success", next: "Saisir la facture" },
  facture: { label: "Facture reçue", tone: "warning", next: "Marquer payée" },
  payee: { label: "Payée", tone: "neutral", next: "" },
  annulee: { label: "Annulée", tone: "neutral", next: "" },
} as const satisfies Record<string, Label & { next: string }>;
export type OrderStatus = keyof typeof ORDER_STATUS;

export const CATEGORIES = ["Packs", "Location", "Mobilier et vaisselle", "Décoration", "Son et lumière", "Personnel", "Traiteur et sécurité", "Autre"] as const;
export const UNITS = ["forfait", "pièce", "personne", "table", "lot", "heure", "soirée", "jour", "service"] as const;
export const TRADES = ["Traiteur", "Musique", "Décoration", "Personnel", "Entretien", "Sécurité", "Matériel", "Photo et vidéo", "Autre"] as const;
export const SOURCE_KIND: Record<string, string> = { maison: "Aïssa Events", stock: "Matériel de la maison", prestataire: "Prestataire" };
export const VENDOR_DOC: Record<string, string> = { assurance: "Attestation d'assurance", kbis: "Extrait Kbis", contrat: "Contrat signé", autre: "Autre document" };
export const PAY_METHODS = { virement: "Virement", carte: "Carte bancaire", cheque: "Chèque", especes: "Espèces" } as const;
export type PayMethod = keyof typeof PAY_METHODS;
export const INSURANCE_STATUS = {
  attendue: { label: "Attendue", tone: "neutral" },
  demandee: { label: "Demandée", tone: "warning" },
  deposee: { label: "Déposée, à vérifier", tone: "info" },
  verifiee: { label: "Vérifiée", tone: "success" },
} as const satisfies Record<string, Label>;
export const DEPOSIT_STATUS = {
  attendue: { label: "À recevoir", tone: "warning" },
  recue: { label: "Reçue", tone: "info" },
  rendue: { label: "Rendue", tone: "success" },
} as const satisfies Record<string, Label>;
export const EXPENSE_CATEGORIES = ["Fournitures", "Transport", "Réparation", "Personnel", "Alimentation", "Autre"] as const;
export const DECOR_STYLES = ["Chic", "Bohème", "Orientale", "Afro Chic"] as const;

/** Les pièces vérifiées pendant l'état des lieux. */
export const ROOMS = [
  { key: "salle", name: "Pièce principale", hint: "Sol, murs, éclairage" },
  { key: "verriere", name: "Verrière", hint: "Vitrages et rideaux" },
  { key: "terrasse", name: "Terrasse", hint: "Sol et mobilier extérieur" },
  { key: "traiteur", name: "Espace traiteur", hint: "Plans de travail et réfrigérateur" },
  { key: "sanitaires", name: "Sanitaires", hint: "Propreté et équipements" },
  { key: "mobilier", name: "Mobilier et sono", hint: "Chaises, tables, enceinte" },
] as const;

/** « Bonjour Nadia » : le contact ou le client, sans l'initiale de « Nadia B. ». */
export const greeting = (c: { name: string; contactName?: string } | null | undefined): string => `Bonjour ${c?.contactName ?? c?.name ?? ""}`.replace(/ \p{Lu}\.$/u, "").trim();
