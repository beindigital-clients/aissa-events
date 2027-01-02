/**
 * Données du hub. Montants en centimes entiers (prix de vente TTC, coûts hors taxes), jours au format « AAAA-MM-JJ », instants en
 * millisecondes. Une fiche que d'autres citent ne s'efface pas : elle est archivée.
 */
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

const lit = <T extends string>(...values: readonly T[]) => v.union(...values.map((x) => v.literal(x)));

export const vSource = lit("maison", "stock", "prestataire");
export const vLine = v.object({
  /** Clé stable de la ligne : sert à comparer deux versions d'un devis. */
  key: v.string(),
  itemId: v.optional(v.id("catalogItems")),
  name: v.string(),
  description: v.optional(v.string()),
  unit: v.optional(v.string()),
  qty: v.number(),
  priceCents: v.number(),
  /** Coût unitaire hors taxes et prestataire, pour une ligne libre. */
  costCents: v.optional(v.number()),
  vendorId: v.optional(v.id("vendors")),
  /** Composition gardée à l'envoi, pour une unité : le catalogue peut changer ensuite. `leaves` porte des coûts : jamais montré au client. */
  frozen: v.optional(v.object({
    includes: v.array(v.object({ name: v.string(), qty: v.number() })),
    leaves: v.array(v.object({ itemId: v.optional(v.id("catalogItems")), name: v.string(), qty: v.number(), costCents: v.number(), source: vSource, vendorId: v.optional(v.id("vendors")), stockItemId: v.optional(v.id("stockItems")) })),
  })),
});
export const vClause = v.object({ key: v.string(), title: v.string(), body: v.string(), fixed: v.boolean() });
export const vChecklistStep = v.object({ key: v.string(), label: v.string(), offsetDays: v.number(), who: v.string() });
export const vRunStep = v.object({ time: v.string(), label: v.string(), who: v.string(), key: v.boolean() });
export const vSignature = v.object({
  name: v.string(),
  at: v.number(),
  way: lit("en_ligne", "papier"),
  ip: v.optional(v.string()),
  userAgent: v.optional(v.string()),
  /** Empreinte du document signé (SHA-256) : prouve que le texte n'a pas changé depuis. */
  hash: v.optional(v.string()),
  /** Document papier numérisé. */
  fileId: v.optional(v.id("files")),
});
/** Ce qu'une modification peut changer. Sans horaires, ceux de l'événement restent. */
export const vTerms = v.object({ lines: v.array(vLine), discountCents: v.number(), guests: v.number(), date: v.string(), startTime: v.optional(v.string()), endTime: v.optional(v.string()), totalCents: v.number() });
export const vRequestStatus = lit("nouveau", "repondu", "visite", "devis", "gagne", "perdu");
export const vRequestSource = lit("site", "entreprise", "whatsapp", "calendly", "telephone", "manuel");
export const vVenue = lit("espace", "exterieur");
export const vOrderStatus = lit("a_envoyer", "envoyee", "confirmee", "facture", "payee", "annulee");
export const vPayMethod = lit("virement", "carte", "cheque", "especes");
export const vRoomCheck = v.object({
  key: v.string(),
  state: lit("ok", "probleme"),
  note: v.optional(v.string()),
  costCents: v.optional(v.number()),
  photos: v.array(v.id("files")),
});
export const vCompany = v.object({
  companyName: v.string(),
  address: v.string(),
  postalCode: v.string(),
  city: v.string(),
  siret: v.string(),
  vatNumber: v.string(),
  legalForm: v.string(),
  email: v.string(),
  phone: v.string(),
  website: v.string(),
  iban: v.string(),
  bic: v.string(),
});

export default defineSchema({
  // ------------------------------------------------------------------ comptes
  users: defineTable({ name: v.string(), email: v.string(), role: lit("admin", "equipe"), disabledAt: v.optional(v.number()), largeText: v.optional(v.boolean()) }).index("by_email", ["email"]),
  credentials: defineTable({
    userId: v.id("users"),
    email: v.string(),
    hash: v.string(),
    salt: v.string(),
    iterations: v.number(),
    failedAttempts: v.optional(v.array(v.number())),
    resetRequests: v.optional(v.array(v.number())),
  }).index("by_email", ["email"]).index("by_user", ["userId"]),
  authSessions: defineTable({ userId: v.id("users"), tokenHash: v.string(), createdAt: v.number(), lastUsedAt: v.number(), expiresAt: v.number(), device: v.optional(v.string()), revokedAt: v.optional(v.number()) })
    .index("by_token", ["tokenHash"])
    .index("by_user", ["userId"]),
  /** Liens à usage unique : mot de passe oublié, invitation. Seule l'empreinte du lien est gardée. */
  authLinks: defineTable({ kind: lit("reset", "invitation"), tokenHash: v.string(), userId: v.optional(v.id("users")), email: v.string(), name: v.optional(v.string()), role: v.optional(lit("admin", "equipe")), expiresAt: v.number(), usedAt: v.optional(v.number()) })
    .index("by_token", ["tokenHash"])
    .index("by_email", ["email"]),
  signingKeys: defineTable({ kid: v.string(), privatePkcs8: v.string(), publicJwk: v.string(), createdAt: v.number() }),
  /** Limites d'appels des pages publiques : une ligne par clé (adresse, formulaire, espace client). */
  rateLimits: defineTable({ key: v.string(), times: v.array(v.number()) }).index("by_key", ["key"]),

  // ------------------------------------------------------------------ réglages
  settings: defineTable({
    companyName: v.string(), address: v.string(), postalCode: v.string(), city: v.string(), siret: v.string(), vatNumber: v.string(), legalForm: v.string(),
    email: v.string(), phone: v.string(), website: v.string(), iban: v.string(), bic: v.string(), ownerName: v.string(),
    vatMode: lit("assujetti", "franchise"), vatRateBp: v.number(),
    depositPct: v.number(), balanceDays: v.number(), quoteValidityDays: v.number(), cautionCents: v.number(), extraHourCents: v.number(), capacity: v.number(),
    fixedCosts: v.array(v.object({ label: v.string(), monthlyCents: v.number() })),
    clauses: v.array(vClause), checklist: v.array(vChecklistStep), run: v.array(vRunStep),
    /** Guide de démarrage de l'accueil : contrat relu, guide masqué. */
    contractReviewedAt: v.optional(v.number()), guideHiddenAt: v.optional(v.number()),
  }),
  /** Numérotation continue des devis, factures, commandes et modifications, par année. */
  counters: defineTable({ kind: v.string(), year: v.number(), value: v.number() }).index("by_kind_year", ["kind", "year"]),

  // ------------------------------------------------------------------ ventes
  clients: defineTable({
    name: v.string(), kind: lit("particulier", "entreprise"), contactName: v.optional(v.string()), email: v.optional(v.string()), phone: v.optional(v.string()),
    address: v.optional(v.string()), siret: v.optional(v.string()), notes: v.optional(v.string()), archivedAt: v.optional(v.number()),
  }).index("by_email", ["email"]).index("by_name", ["name"]),
  requests: defineTable({
    status: vRequestStatus, source: vRequestSource, name: v.string(), company: v.optional(v.string()), email: v.optional(v.string()), phone: v.optional(v.string()),
    eventType: v.string(), eventDate: v.optional(v.string()), guests: v.optional(v.number()), wish: v.optional(v.string()),
    /** Réponses supplémentaires du formulaire, telles quelles. */
    details: v.array(v.object({ label: v.string(), value: v.string() })),
    clientId: v.optional(v.id("clients")), quoteId: v.optional(v.id("quotes")), eventId: v.optional(v.id("events")),
    /** Identifiant d'origine (formulaire, conversation) : un même envoi reçu deux fois n'est enregistré qu'une fois. */
    externalId: v.optional(v.string()), receivedAt: v.number(), lastMessageAt: v.number(), archivedAt: v.optional(v.number()),
    /** Pourquoi la demande est classée sans suite. */
    closedReason: v.optional(v.string()),
  }).index("by_status", ["status", "lastMessageAt"]).index("by_external", ["externalId"]).index("by_last", ["lastMessageAt"]).index("by_client", ["clientId"]),
  requestMessages: defineTable({ requestId: v.id("requests"), from: lit("client", "agence"), channel: lit("site", "email", "whatsapp", "telephone", "note"), body: v.string(), at: v.number(), emailId: v.optional(v.id("emails")), userId: v.optional(v.id("users")), externalId: v.optional(v.string()) }).index("by_request", ["requestId", "at"]).index("by_external", ["externalId"]),
  catalogItems: defineTable({
    name: v.string(), category: v.string(), description: v.optional(v.string()), unit: v.string(), priceCents: v.number(), costCents: v.number(),
    source: vSource, vendorId: v.optional(v.id("vendors")), stockItemId: v.optional(v.id("stockItems")),
    components: v.optional(v.array(v.object({ itemId: v.id("catalogItems"), qty: v.number() }))),
    /** Élément interne (charges du lieu) : compté dans les coûts, jamais proposé à la vente. */
    internal: v.optional(v.boolean()),
    /** Coût jamais renseigné (catalogue importé) : `costCents` vaut 0, et l'écran le signale. */
    costPending: v.optional(v.boolean()),
    order: v.number(), archivedAt: v.optional(v.number()),
  }).index("by_category", ["category", "order"]).index("by_vendor", ["vendorId"]).index("by_stock", ["stockItemId"]),
  quotes: defineTable({
    number: v.string(), status: lit("brouillon", "envoye", "signe", "refuse", "annule"), clientId: v.id("clients"), requestId: v.optional(v.id("requests")), eventId: v.optional(v.id("events")),
    eventName: v.string(), eventType: v.string(), eventDate: v.string(), startTime: v.optional(v.string()), endTime: v.optional(v.string()), guests: v.number(), venue: vVenue, venueAddress: v.optional(v.string()),
    lines: v.array(vLine), discountCents: v.number(), totalCents: v.number(), vatMode: lit("assujetti", "franchise"), vatRateBp: v.number(),
    depositPct: v.number(), balanceDays: v.number(), cautionCents: v.number(), message: v.optional(v.string()), validUntil: v.string(),
    /** Lien secret de l'espace client : 43 caractères tirés au hasard. Le même sert au dossier de l'événement. */
    token: v.string(), clauses: v.array(vClause), company: vCompany,
    createdAt: v.number(), updatedAt: v.number(), sentAt: v.optional(v.number()), remindedAt: v.optional(v.number()), views: v.array(v.number()),
    signature: v.optional(vSignature), refusedAt: v.optional(v.number()), refusedReason: v.optional(v.string()),
    /** Nouvelle version d'un devis déjà envoyé : à l'envoi, elle prend sa place et son lien. L'ancien reste consultable, annulé. */
    replacesId: v.optional(v.id("quotes")), replacedById: v.optional(v.id("quotes")),
  }).index("by_status", ["status"]).index("by_client", ["clientId"]).index("by_event", ["eventId"]).index("by_token", ["token"]).index("by_number", ["number"]).index("by_date", ["eventDate"]),
  amendments: defineTable({
    number: v.string(), eventId: v.id("events"), quoteId: v.id("quotes"), status: lit("brouillon", "envoye", "accepte", "refuse", "annule"),
    before: vTerms,
    after: vTerms,
    diffCents: v.number(), note: v.optional(v.string()), createdAt: v.number(), sentAt: v.optional(v.number()), decidedAt: v.optional(v.number()), signature: v.optional(vSignature), refusedReason: v.optional(v.string()),
  }).index("by_event", ["eventId"]).index("by_status", ["status"]),
  invoices: defineTable({
    /** Absent tant que la facture est seulement prévue : le numéro est attribué à l'émission, sans trou. */
    number: v.optional(v.string()), kind: lit("acompte", "solde", "complement", "avoir"), status: lit("prevue", "emise", "payee", "annulee"),
    eventId: v.id("events"), quoteId: v.id("quotes"), clientId: v.id("clients"),
    /** Un avoir porte un montant négatif. */
    amountCents: v.number(), vatMode: lit("assujetti", "franchise"), vatRateBp: v.number(), label: v.string(), refInvoiceId: v.optional(v.id("invoices")),
    issueOn: v.string(), dueOn: v.string(), issuedAt: v.optional(v.number()), company: v.optional(vCompany), clientSnapshot: v.optional(v.object({ name: v.string(), address: v.string(), email: v.string(), siret: v.string(), contactName: v.optional(v.string()), kind: v.optional(lit("particulier", "entreprise")) })),
    /** Figé à l'émission, pour que la facture se réimprime toujours à l'identique. `lines` et `already` : sur un solde seulement. */
    detail: v.optional(v.object({
      quoteNumber: v.string(), eventName: v.string(), eventDate: v.string(), lines: v.optional(v.array(vLine)), discountCents: v.optional(v.number()), totalCents: v.optional(v.number()),
      already: v.optional(v.array(v.object({ number: v.string(), label: v.string(), cents: v.number() }))),
    })),
    paidOn: v.optional(v.string()), paidBy: v.optional(vPayMethod), remindedAt: v.optional(v.number()),
    /** Avoir réglé en même temps que cette facture, dont il a été déduit. Lui-même s'il a été remboursé à part. */
    paidWithId: v.optional(v.id("invoices")),
  }).index("by_status", ["status", "dueOn"]).index("by_event", ["eventId"]).index("by_client", ["clientId"]).index("by_number", ["number"]).index("by_paid", ["paidOn"]),

  // ------------------------------------------------------------------ événements
  events: defineTable({
    /** `blocage` : l'Espace Events est fermé à la réservation ce jour-là. */
    kind: lit("evenement", "visite", "blocage"), status: lit("option", "confirme", "termine", "annule"), name: v.string(), clientId: v.optional(v.id("clients")), requestId: v.optional(v.id("requests")), quoteId: v.optional(v.id("quotes")),
    type: v.string(), date: v.string(), startTime: v.optional(v.string()), endTime: v.optional(v.string()), guests: v.number(), venue: vVenue, venueAddress: v.optional(v.string()),
    /** Prestations en vigueur : celles du devis signé, puis de la dernière modification acceptée. */
    lines: v.array(vLine), discountCents: v.number(), totalCents: v.number(),
    /** Coûts prévus à la signature, hors taxes : base de la comparaison avec le réel. */
    planned: v.optional(v.object({ vendors: v.array(v.object({ vendorId: v.id("vendors"), cents: v.number() })), internalCents: v.number() })),
    choices: v.object({ guests: v.optional(v.number()), guestsConfirmedAt: v.optional(v.number()), style: v.optional(v.string()), note: v.optional(v.string()) }),
    insurance: v.object({ status: lit("attendue", "demandee", "deposee", "verifiee"), fileId: v.optional(v.id("files")) }),
    caution: v.object({ cents: v.number(), status: lit("attendue", "recue", "rendue"), method: v.optional(vPayMethod), receivedOn: v.optional(v.string()), returnedOn: v.optional(v.string()), keptCents: v.number(), keptReason: v.optional(v.string()) }),
    notes: v.optional(v.string()), review: v.optional(v.object({ at: v.number(), note: v.optional(v.string()) })), cancelledAt: v.optional(v.number()), cancelReason: v.optional(v.string()),
  }).index("by_date", ["date"]).index("by_status", ["status", "date"]).index("by_client", ["clientId"]).index("by_request", ["requestId"]),
  tasks: defineTable({ eventId: v.id("events"), key: v.optional(v.string()), label: v.string(), dueOn: v.string(), who: v.string(), doneAt: v.optional(v.number()), order: v.number() }).index("by_event", ["eventId", "order"]).index("by_due", ["doneAt", "dueOn"]),
  runSteps: defineTable({ eventId: v.id("events"), time: v.string(), label: v.string(), who: v.string(), key: v.boolean(), order: v.number() }).index("by_event", ["eventId", "order"]),
  inventories: defineTable({ eventId: v.id("events"), phase: lit("entree", "sortie"), rooms: v.array(vRoomCheck), signature: v.optional(vSignature) }).index("by_event", ["eventId", "phase"]),
  /** Matériel sorti de la réserve pour un événement, puis revenu. */
  gear: defineTable({ eventId: v.id("events"), stockItemId: v.id("stockItems"), out: v.boolean(), back: v.boolean(), missing: v.number() }).index("by_event", ["eventId"]).index("by_stock", ["stockItemId"]),
  expenses: defineTable({ eventId: v.optional(v.id("events")), label: v.string(), category: v.string(), cents: v.number(), on: v.string(), vendorId: v.optional(v.id("vendors")), fileId: v.optional(v.id("files")) }).index("by_event", ["eventId"]).index("by_date", ["on"]),

  // ------------------------------------------------------------------ achats
  vendors: defineTable({
    name: v.string(), trade: v.string(), contactName: v.optional(v.string()), email: v.optional(v.string()), phone: v.optional(v.string()), city: v.optional(v.string()), address: v.optional(v.string()), siret: v.optional(v.string()),
    depositTerms: v.optional(v.string()), payTerms: v.optional(v.string()), leadTime: v.optional(v.string()), rating: v.optional(v.number()), notes: v.optional(v.string()), archivedAt: v.optional(v.number()),
    /** Documents demandés au prestataire et pas encore reçus. */
    askedDocs: v.optional(v.array(v.object({ kind: lit("assurance", "kbis", "contrat", "autre"), at: v.number() }))),
  }).index("by_trade", ["trade", "name"]).index("by_name", ["name"]),
  vendorDocs: defineTable({ vendorId: v.id("vendors"), kind: lit("assurance", "kbis", "contrat", "autre"), label: v.optional(v.string()), fileId: v.optional(v.id("files")), expiresOn: v.optional(v.string()) }).index("by_vendor", ["vendorId"]).index("by_expiry", ["expiresOn"]),
  orders: defineTable({
    number: v.string(), vendorId: v.id("vendors"), eventId: v.optional(v.id("events")), status: vOrderStatus, title: v.string(),
    lines: v.array(v.object({ name: v.string(), qty: v.number(), unitCents: v.number() })), totalCents: v.number(), neededOn: v.optional(v.string()), note: v.optional(v.string()),
    /** Commande née d'un devis signé (`auto`) : une modification acceptée l'ajuste. */
    auto: v.boolean(), changed: v.optional(v.boolean()), rental: v.optional(v.object({ stockItemId: v.id("stockItems"), qty: v.number() })),
    sentAt: v.optional(v.number()), confirmedAt: v.optional(v.number()), invoice: v.optional(v.object({ ref: v.string(), cents: v.number(), dueOn: v.optional(v.string()), fileId: v.optional(v.id("files")), at: v.number() })), paidOn: v.optional(v.string()), paidBy: v.optional(vPayMethod),
  }).index("by_status", ["status"]).index("by_vendor", ["vendorId"]).index("by_event", ["eventId"]),
  stockItems: defineTable({ name: v.string(), category: v.string(), owned: v.number(), broken: v.number(), place: v.optional(v.string()), rentVendorId: v.optional(v.id("vendors")), rentCents: v.optional(v.number()), notes: v.optional(v.string()), archivedAt: v.optional(v.number()),
    /** Quantité jamais comptée (catalogue importé) : aucun manque n'est calculé tant qu'elle n'est pas renseignée. */
    toCount: v.optional(v.boolean()) }).index("by_name", ["name"]),

  // ------------------------------------------------------------------ site
  /** Modifications préparées mais pas encore mises en ligne. `before` et `after` : le champ Sanity en JSON ; `path` vide : la fiche entière. */
  siteDrafts: defineTable({ docId: v.string(), docType: v.optional(v.string()), docLabel: v.optional(v.string()), path: v.string(), label: v.string(), before: v.string(), after: v.string(), updatedAt: v.number(), revisionId: v.optional(v.id("siteRevisions")) }).index("by_doc", ["docId", "path"]),
  siteRevisions: defineTable({ docId: v.string(), docType: v.optional(v.string()), docLabel: v.string(), at: v.number(), userId: v.optional(v.id("users")), changes: v.array(v.object({ path: v.string(), label: v.string(), before: v.string(), after: v.string() })), revertedAt: v.optional(v.number()) }).index("by_doc", ["docId", "at"]).index("by_at", ["at"]),

  // ------------------------------------------------------------------ transversal
  files: defineTable({ storageId: v.id("_storage"), name: v.string(), type: v.string(), size: v.number(), by: lit("equipe", "client"), eventId: v.optional(v.id("events")), at: v.number() }).index("by_event", ["eventId"]).index("by_storage", ["storageId"]),
  /** Messages à envoyer. Sans messagerie configurée, ils restent « à envoyer à la main ». */
  emails: defineTable({
    to: v.string(), toName: v.optional(v.string()), subject: v.string(), body: v.string(), action: v.optional(v.object({ label: v.string(), url: v.string() })), status: lit("attente", "envoye", "echec", "manuel"), kind: v.string(), error: v.optional(v.string()),
    requestId: v.optional(v.id("requests")), quoteId: v.optional(v.id("quotes")), eventId: v.optional(v.id("events")), invoiceId: v.optional(v.id("invoices")), orderId: v.optional(v.id("orders")), createdAt: v.number(), sentAt: v.optional(v.number()),
    /** L'envoi a commencé : l'action qui a écrit ce message ne s'annule plus. */
    sendingAt: v.optional(v.number()),
  }).index("by_status", ["status", "createdAt"]).index("by_event", ["eventId"]).index("by_quote", ["quoteId"]),
  /** Journal lisible : « Devis D-2027-001 signé par Inès ». */
  activity: defineTable({ at: v.number(), text: v.string(), kind: v.string(), by: lit("equipe", "client", "systeme"), userId: v.optional(v.id("users")), eventId: v.optional(v.id("events")), requestId: v.optional(v.id("requests")), quoteId: v.optional(v.id("quotes")), clientId: v.optional(v.id("clients")) }).index("by_at", ["at"]).index("by_event", ["eventId", "at"]),
  /** Ce qu'une action a écrit, gardé dix minutes pour pouvoir l'annuler. */
  undos: defineTable({ userId: v.id("users"), at: v.number(), ops: v.string() }).index("by_at", ["at"]),
});
