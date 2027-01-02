/**
 * Ce qu'on peut modifier sur le site, et comment le nommer. Cette table est dérivée des schémas Sanity du site (`sanity/schemas` du
 * dossier parent). `tests/site-schema.test.ts` les compare : un champ ajouté, retiré ou changé là-bas fait échouer ce test tant qu'il
 * n'est pas décrit ici, ou rangé dans `PROTECTED`.
 *
 * Aucun import : ce fichier sert à la fois aux fonctions Convex et à l'écran.
 */
export type Kind =
  | "texte" | "long" | "titre" | "riche" | "photo" | "photos" | "mots" | "liste" | "choix" | "cases" | "oui" | "nombre" | "jour" | "lien"
  | "bouton" | "boutons" | "fiches" | "fiche";

export interface Field {
  path: string;
  label: string;
  kind: Kind;
  /**
   * Limites du schéma : nombre de caractères, ou nombre d'éléments pour une liste. `cases` avec `max: 1` s'écrit comme un simple texte :
   * le site compare la page d'une prestation à un texte, et ne montrerait pas une liste.
   */
  min?: number;
  max?: number;
  /** Longueur conseillée, simple indication. */
  ideal?: number;
  required?: boolean;
  help?: string;
  options?: readonly { value: string; label: string }[];
  /** Champs d'un élément de liste. Le premier sert de nom à l'élément. */
  fields?: Field[];
  /** Nom d'un élément, pour « Ajouter … ». */
  one?: string;
  /** `_type` que Sanity attend sur un élément de liste. */
  itemType?: string;
  /** Type de fiche visé par `fiche` et `fiches`. */
  ref?: string;
  /** Un jour enregistré comme un instant complet. */
  instant?: boolean;
}

export interface Section {
  key: string;
  title: string;
  /** Objet Sanity qui porte ces champs ; vide : à la racine du document. */
  base: string;
  type?: string;
  fields: Field[];
  /** La partie peut être masquée (champ `enabled`). */
  toggle?: boolean;
  note?: string;
  /** Les fiches affichées dans cette partie se modifient sur une autre page du hub. */
  more?: { page: string; label: string };
}

export interface Collection {
  type: string;
  /** « un avis », « cet avis », « Ajouter un avis ». */
  one: string;
  the: string;
  many: string;
  sections: Section[];
  /** Comme sur le site : à la main (`starred` : les fiches mises en avant d'abord), par mise en avant puis date, ou par date. */
  sort: "order" | "featured" | "date";
  starred?: boolean;
  /** Champ à choix qui range les fiches par page du site. */
  group?: string;
  /** L'adresse de la fiche sur le site, à partir de son slug. */
  url?: string;
  slug?: boolean;
  /** Valeurs posées à la création, sans les demander. */
  defaults?: Record<string, unknown>;
  add: string;
  /** Champ qui nomme la fiche dans une liste. */
  name: string;
}

export interface SitePage {
  slug: string;
  name: string;
  summary: string;
  group: "Pages" | "Contenus" | "Réglages";
  /** Document unique de la page : son identifiant est aussi son type. */
  doc?: string;
  url: string;
  sections: Section[];
  collection?: Collection;
}

// ------------------------------------------------------------------------------------------------ briques

type Opts = Partial<Omit<Field, "path" | "label" | "kind">>;
const f = (path: string, label: string, kind: Kind, o: Opts = {}): Field => ({ path, label, kind, ...o });
const opts = (o: Record<string, string>) => Object.entries(o).map(([value, label]) => ({ value, label }));

const eyebrow = f("eyebrow", "Petit texte au-dessus du titre", "texte", { ideal: 60 });
const title = (o: Opts = {}) => f("title", "Titre", "titre", { ideal: 60, ...o });
const intro = f("intro", "Texte d'introduction", "long", { ideal: 300 });
const words = (path: string, label: string, o: Opts = {}) => f(path, label, "mots", o);
const buttons = (o: Opts = {}) => f("ctas", "Boutons", "boutons", { max: 2, one: "un bouton", itemType: "cta", ...o });
const section = (key: string, name: string, type: string, fields: Field[], o: Partial<Section> = {}): Section => ({ key, title: name, base: key, type, fields, toggle: true, ...o });
const root = (key: string, name: string, fields: Field[], o: Partial<Section> = {}): Section => ({ key, title: name, base: "", fields, ...o });

const hero = (image = true) =>
  section("hero", "Haut de la page", "heroSection", [
    eyebrow,
    f("title", "Titre en haut de la page", "titre", { required: true, min: 5, max: 160, ideal: 60 }),
    f("subtitle", "Texte sous le titre", "long", { ideal: 220 }),
    ...(image ? [f("image", "Grande photo", "photo")] : []),
    buttons(),
  ]);
const trust = section("trustBar", "Bandeau de confiance", "trustBarSection", [
  f("items", "Points forts", "liste", { min: 2, max: 6, one: "un point fort", fields: [f("value", "En gras", "texte", { ideal: 20 }), f("label", "En dessous", "texte", { ideal: 50 })] }),
]);
const caseStudies = (key: string) =>
  section(key, "Projets en vedette", "caseStudiesSection", [
    eyebrow, title(), intro,
    f("selectedRealisations", "Réalisations présentées", "fiches", { ref: "realisation", min: 1, max: 4, one: "une réalisation", help: "Deux réalisations donnent le meilleur résultat. Sans réalisation choisie, cette partie n'apparaît pas." }),
    f("footerEyebrow", "Petite phrase au-dessus du bouton", "texte", { ideal: 60 }),
    f("footerCta", "Bouton", "bouton"),
  ], { more: { page: "realisations", label: "Modifier les réalisations" } });
const testimonials = section("testimonials", "Avis", "testimonialsSection", [
  eyebrow, title(),
  f("selectedTestimonials", "Avis affichés", "fiches", { ref: "testimonial", one: "un avis", help: "Sans choix de votre part, le site affiche vos avis les plus mis en avant." }),
], { more: { page: "avis", label: "Modifier les avis" } });
const faq = section("faq", "Questions fréquentes", "faqSection", [
  eyebrow, title(),
  f("selectedItems", "Questions affichées", "fiches", { ref: "faqItem", one: "une question", help: "Sans choix de votre part, le site affiche toutes les questions prévues pour cette page." }),
], { more: { page: "questions", label: "Modifier les questions" } });
const packsMore = { page: "packs", label: "Modifier les packs" };
const selectedPacks = f("selectedPacks", "Packs affichés", "fiches", { ref: "pack", one: "un pack", help: "Sans choix de votre part, le site affiche tous les packs prévus pour cette page." });
const finalCta = (key = "finalCta", name = "Dernière invitation à vous contacter") =>
  section(key, name, "ctaSection", [title({ required: true }), f("description", "Texte", "long", { ideal: 200 }), buttons({ min: 1 })]);
const sticky = section("stickyCta", "Bouton qui suit le visiteur", "stickyCtaSection", [
  f("label", "Texte", "texte", { ideal: 25 }), f("subLabel", "Petit texte dessous", "texte", { ideal: 35 }), f("cta", "Bouton", "bouton"),
]);
const carte = section("alacarte", "Prestations à la carte", "aLaCarteSection", [
  eyebrow, title(), intro,
  f("selectedServices", "Prestations affichées", "fiches", { ref: "service", one: "une prestation", help: "Sans choix de votre part, le site affiche toutes les prestations prévues pour cette page." }),
  f("footerNote", "Note en bas", "long", { ideal: 160 }),
], { more: { page: "prestations", label: "Modifier les prestations" } });
const conditions = (key: string, name: string, item: string, footnote: boolean) =>
  section(key, name, "conditionsSection", [
    eyebrow, title(), intro,
    f("items", item === "une condition" ? "Conditions" : "Raisons", "liste", { min: 1, max: 8, one: item, fields: [f("title", "Titre court", "texte", { required: true, ideal: 50 }), f("description", "Texte", "long", { ideal: 250 })] }),
    ...(footnote ? [f("footnote", "Petite mention en bas", "long", { ideal: 200 })] : []),
  ]);
const lieux = (image: boolean) =>
  section("lieux", "Lieux possibles", "lieuxSection", [
    eyebrow, title(), intro,
    f("items", "Lieux", "liste", {
      min: 1, max: 6, one: "un lieu",
      fields: [f("title", "Nom", "texte", { required: true, ideal: 40 }), f("description", "Texte", "long", { ideal: 250 }), ...(image ? [f("image", "Photo", "photo")] : []), words("highlights", "Caractéristiques"), f("cta", "Bouton", "bouton")],
    }),
  ]);
const ceremonies = (key: string, name: string, image: boolean) =>
  section(key, name, "ceremoniesSection", [
    eyebrow, title(), intro,
    f("items", name, "liste", {
      min: 2, max: 6, one: key === "occasions" ? "une occasion" : "une cérémonie",
      fields: [f("title", "Nom", "texte", { required: true, ideal: 40 }), f("description", "Texte", "long", { ideal: 250 }), ...(image ? [f("image", "Photo", "photo")] : []), words("highlights", "Points clés")],
    }),
  ]);
const process = (key: string, name: string) =>
  section(key, name, "processSection", [
    eyebrow, title(),
    f("steps", "Étapes", "liste", { min: 2, max: 6, one: "une étape", fields: [f("italic", "Début, en italique", "texte", { ideal: 25 }), f("rest", "Suite", "texte", { ideal: 30 }), f("description", "Texte", "long", { required: true, ideal: 180 })] }),
    ...(key === "process" && name === "Comment ça se passe" ? [f("cta", "Bouton", "bouton")] : []),
  ]);
const google = (key = "seo"): Section => ({
  key, title: "Dans Google", base: "seo", type: "seo",
  fields: [f("title", "Titre dans les résultats Google", "texte", { max: 70, ideal: 60 }), f("description", "Texte dans les résultats Google", "long", { max: 180, ideal: 155 })],
  note: "Ce que voit une personne qui vous trouve dans Google.",
});

// ------------------------------------------------------------------------------------------------ fiches

const SCOPES = opts({ homepage: "Accueil", mariage: "Mariages", evenement: "Entreprises", espace: "Espace Events" });

const AVIS: Collection = {
  type: "testimonial", one: "un avis", the: "cet avis", many: "avis", add: "Ajouter un avis", name: "authorName", sort: "order", starred: true, defaults: { source: "direct", featured: true },
  sections: [root("avis", "Avis", [
    f("authorName", "Nom de la personne", "texte", { required: true, ideal: 40 }),
    f("quote", "Son avis", "long", { required: true, min: 20, max: 800 }),
    f("authorRole", "Précision sous le nom", "texte", { ideal: 50, help: "Par exemple : Mariage, juillet 2025." }),
    f("rating", "Note sur 5", "nombre", { min: 1, max: 5 }),
    f("eventType", "Type d'événement", "choix", { options: opts({ mariage: "Mariage", anniversaire: "Anniversaire", corporate: "Événement d'entreprise", ceremonie: "Cérémonie", espace: "Espace Events", autre: "Autre" }) }),
    f("authorImage", "Photo", "photo"),
    f("featured", "Mis en avant", "oui", { help: "Les avis mis en avant passent en premier." }),
  ])],
};
const QUESTIONS: Collection = {
  type: "faqItem", one: "une question", the: "cette question", many: "questions", add: "Ajouter une question", name: "question", sort: "order",
  sections: [root("question", "Question", [
    f("question", "Question", "texte", { required: true, min: 5, max: 200, ideal: 90 }),
    f("answer", "Réponse", "riche", { required: true }),
    f("scope", "Affichée sur", "cases", { min: 1, options: SCOPES }),
  ])],
};
const PACKS: Collection = {
  type: "pack", one: "un pack", the: "ce pack", many: "packs", add: "Ajouter un pack", name: "title", sort: "order", slug: true, group: "type",
  sections: [root("pack", "Pack", [
    f("title", "Nom du pack", "texte", { required: true, min: 2, max: 80, ideal: 40 }),
    f("type", "Page où il s'affiche", "choix", { required: true, options: opts({ mariage: "Mariages", evenement: "Entreprises", celebration: "Espace Events, Pack Célébration", fiesta: "Espace Events, Pack Festivité" }) }),
    f("tagline", "Phrase d'accroche", "texte", { max: 140, ideal: 100 }),
    f("priceFrom", "Prix de départ, en euros", "nombre", { help: "Laissez vide pour ne pas afficher de montant." }),
    f("priceLabel", "Texte à la place du prix", "texte", { ideal: 30, help: "Par exemple : Sur devis." }),
    words("idealFor", "Idéal pour", { help: "Affiché sur la page Entreprises." }),
    words("includedItems", "Ce qui est inclus"),
    words("excludedItems", "En option"),
    f("cta", "Bouton", "bouton"),
    f("featured", "Mis en avant", "oui"),
  ])],
};
const PRESTATIONS: Collection = {
  type: "service", one: "une prestation", the: "cette prestation", many: "prestations", add: "Ajouter une prestation", name: "title", sort: "order", group: "scope",
  sections: [root("prestation", "Prestation", [
    f("title", "Nom", "texte", { required: true, min: 2, max: 80, ideal: 50 }),
    f("category", "Famille", "choix", { required: true, options: opts({ coordination: "Coordination et organisation", decoration: "Décoration et scénographie", talent: "Animation et artistes", logistique: "Logistique et technique", lieu: "Lieu", autre: "Autre" }) }),
    f("scope", "Affichée sur", "cases", { min: 1, max: 1, options: SCOPES.slice(1) }),
    f("priceLabel", "Prix affiché", "texte", { ideal: 30, help: "Par exemple : Dès 250 €, ou Sur devis." }),
  ])],
};
const REALISATIONS: Collection = {
  type: "realisation", one: "une réalisation", the: "cette réalisation", many: "réalisations", add: "Ajouter une réalisation", name: "title", sort: "featured", url: "/realisations/", slug: true,
  sections: [
    root("identite", "L'événement", [
      f("title", "Titre", "titre", { required: true, ideal: 70 }),
      f("shortTitle", "Titre court, sur la vignette", "texte", { ideal: 30 }),
      f("italicSubtitle", "Suite du titre, en italique", "texte", { ideal: 40 }),
      f("type", "Type d'événement", "choix", { required: true, options: opts({ mariage: "Mariage", ceremonie: "Cérémonie", pro: "Professionnel", famille: "Famille", autre: "Autre" }) }),
      f("typeLabel", "Nom du type affiché", "texte", { ideal: 25, help: "Par exemple : Événement pro." }),
      f("eventDate", "Date de l'événement", "jour"),
      f("location", "Lieu", "texte", { ideal: 50 }),
      f("guestCount", "Nombre d'invités", "nombre"),
      f("theme", "Thème", "texte", { ideal: 40 }),
      f("featured", "Mise en avant", "oui", { help: "Les réalisations mises en avant passent en premier." }),
    ]),
    root("photos", "Photos", [
      f("cover", "Photo principale", "photo", { required: true }),
      f("moodBoard", "Petites photos d'ambiance", "photos", { max: 4 }),
      f("gallery", "Galerie", "photos"),
    ]),
    root("recit", "Le récit", [
      f("story", "Récit du projet", "long", { ideal: 900 }),
      f("badge", "Étiquette", "texte", { ideal: 15, help: "Par exemple : Cas n°01." }),
      f("metaItems", "Informations en bref", "liste", { max: 8, one: "une information", fields: [f("label", "Intitulé", "texte", { ideal: 15 }), f("value", "Valeur", "texte", { ideal: 40 })] }),
      f("linkedTestimonial", "Avis affiché avec ce projet", "fiche", { ref: "testimonial" }),
      words("tags", "Mots-clés"),
    ]),
    { key: "citation", title: "Citation du client", base: "quote", fields: [f("text", "Citation", "long", { ideal: 250 }), f("author", "Auteur", "texte", { ideal: 50 })] },
    google(),
  ],
};
const ARTICLES: Collection = {
  type: "post", one: "un article", the: "cet article", many: "articles", add: "Écrire un article", name: "title", sort: "date", url: "/blog/", slug: true,
  sections: [
    root("article", "Article", [
      f("title", "Titre", "texte", { required: true, min: 10, max: 120, ideal: 70 }),
      f("excerpt", "Résumé", "long", { required: true, min: 50, max: 280, help: "Affiché dans la liste des articles." }),
      f("cover", "Photo principale", "photo", { required: true }),
      f("body", "Texte de l'article", "riche", { required: true }),
      f("category", "Catégorie", "fiche", { ref: "category" }),
      f("publishedAt", "Date affichée", "jour", { required: true, instant: true }),
      words("tags", "Mots-clés"),
    ]),
    google(),
  ],
};

// ------------------------------------------------------------------------------------------------ pages

const legal = (slug: string, doc: string, name: string, url: string): SitePage => ({
  slug, doc, name, url, group: "Réglages", summary: "Texte obligatoire du site",
  sections: [root("texte", "Texte", [title({ required: true }), f("lastUpdated", "Dernière mise à jour", "jour"), f("body", "Texte", "riche", { required: true })]), google()],
});

export const PAGES: SitePage[] = [
  {
    slug: "accueil", name: "Page d'accueil", doc: "homePage", url: "/", group: "Pages", summary: "Titre, photo, services, avis, contact",
    sections: [
      section("hero", "Haut de la page", "heroHomeSection", [
        eyebrow,
        f("title", "Titre en haut de la page", "titre", { required: true, ideal: 60 }),
        f("subtitle", "Texte sous le titre", "long", { ideal: 220 }),
        f("image", "Grande photo", "photo"),
        buttons(),
        f("stats", "Chiffres clés", "liste", { max: 3, one: "un chiffre", fields: [f("value", "Chiffre ou mot", "texte", { ideal: 15 }), f("label", "En dessous", "texte", { ideal: 30 })] }),
        f("quoteBadge.label", "Nom au-dessus de la citation", "texte", { ideal: 30 }),
        f("quoteBadge.quote", "Citation sur la photo", "long", { ideal: 110 }),
      ], { toggle: false }),
      section("marquee", "Bandeau qui défile", "marqueeSection", [words("items", "Mots qui défilent", { min: 2, max: 12 })]),
      caseStudies("caseStudies"),
      section("universes", "Vos trois services", "universesSection", [
        eyebrow, title(), intro,
        f("items", "Services", "liste", {
          min: 3, max: 3, one: "un service",
          fields: [
            f("title", "Nom", "texte", { ideal: 20 }), f("italic", "Suite du nom, en italique", "texte", { ideal: 25 }),
            f("shortDesc", "Texte court", "long", { required: true, ideal: 130 }), f("longDesc", "Texte détaillé", "long", { ideal: 350 }),
            words("tags", "Étiquettes", { max: 5 }), f("image", "Photo", "photo"), f("primaryCta", "Premier bouton", "bouton"), f("secondaryCta", "Second bouton", "bouton"),
          ],
        }),
      ]),
      process("process", "Comment ça se passe"),
      section("about", "À propos de vous", "aboutSection", [eyebrow, title({ required: true }), f("body", "Texte", "riche", { help: "Si ce texte est vide, le site affiche votre présentation, à modifier dans « Coordonnées et présentation »." }), f("image", "Photo", "photo")]),
      section("pillars", "Vos valeurs", "pillarsSection", [
        f("quote", "Citation", "titre", { ideal: 80 }), f("quoteAuthor", "Auteur de la citation", "texte", { ideal: 30 }),
        f("items", "Valeurs", "liste", { min: 2, max: 4, one: "une valeur", fields: [f("title", "Titre", "texte", { ideal: 20 }), f("italic", "Suite, en italique", "texte", { ideal: 20 }), f("description", "Texte", "long", { required: true, ideal: 250 })] }),
      ]),
      testimonials, faq,
      section("contact", "Contact", "contactSection", [
        eyebrow, title(), intro,
        f("calendlyEyebrow", "Encadré rendez-vous : petit texte", "texte", { ideal: 30 }), f("calendlyTitle", "Encadré rendez-vous : titre", "texte", { ideal: 50 }),
        f("calendlyDescription", "Encadré rendez-vous : texte", "long", { ideal: 120 }), f("calendlyButtonLabel", "Encadré rendez-vous : bouton", "texte", { ideal: 25 }),
        f("audienceParticulierLabel", "Onglet des particuliers", "texte", { ideal: 15 }), f("formEyebrow", "Formulaire des particuliers : petit texte", "texte", { ideal: 30 }),
        f("formTitle", "Formulaire des particuliers : titre", "titre", { ideal: 40 }), words("formEventTypes", "Types d'événement proposés"),
        f("formSubmitLabel", "Bouton d'envoi", "texte", { ideal: 25 }), f("formSuccessTitle", "Titre après l'envoi", "texte", { ideal: 20 }), f("formSuccessMessage", "Message après l'envoi", "texte", { ideal: 90 }),
        f("audienceProLabel", "Onglet des professionnels", "texte", { ideal: 15 }), f("proFormEyebrow", "Formulaire des professionnels : petit texte", "texte", { ideal: 35 }),
        f("proFormTitle", "Formulaire des professionnels : titre", "titre", { ideal: 40 }), words("proEventTypes", "Types d'événement professionnel proposés"), words("proBudgetRanges", "Budgets proposés"),
        f("proFormSubmitLabel", "Bouton d'envoi des professionnels", "texte", { ideal: 25 }), f("proFormSuccessTitle", "Titre après l'envoi, professionnels", "texte", { ideal: 20 }),
        f("proFormSuccessMessage", "Message après l'envoi, professionnels", "texte", { ideal: 110 }), f("proFormFullLinkLabel", "Lien vers le formulaire complet", "texte", { ideal: 60 }),
      ]),
      google(),
    ],
  },
  {
    slug: "espace-events", name: "Espace Events", doc: "espaceEventsPage", url: "/espace-events", group: "Pages", summary: "Votre lieu, ses packs et ses tarifs",
    sections: [
      hero(), trust,
      section("intro", "Présentation", "aboutSection", [eyebrow, title({ required: true }), f("body", "Texte", "riche")]),
      section("gallery", "Photos du lieu", "gallerySection", [eyebrow, title(), f("images", "Photos", "photos", { min: 2, help: "La mosaïque montre les sept premières photos, dans cet ordre." })]),
      ceremonies("occasions", "Occasions", false),
      section("packs", "Pack Célébration", "packsSection", [eyebrow, intro, selectedPacks], { more: packsMore, note: "Cette partie apparaît à partir de trois packs, avec un petit texte et une introduction." }),
      section("packsFiesta", "Pack Festivité", "packsSection", [eyebrow, intro, selectedPacks], { more: packsMore, note: "Cette partie apparaît à partir de trois packs, avec un petit texte et une introduction." }),
      finalCta("notYetDecided", "Aide au choix"), carte,
      section("locationOnly", "Location seule", "locationPricingSection", [
        eyebrow, title(), intro,
        f("rows", "Tarifs", "liste", { min: 1, max: 8, one: "un tarif", fields: [f("day", "Jour ou créneau", "texte", { required: true, ideal: 30 }), f("hours", "Horaires", "texte", { required: true, ideal: 30 }), f("hoursNote", "Précision", "texte", { ideal: 50 }), f("price", "Tarif", "texte", { required: true, ideal: 12 })] }),
      ]),
      testimonials, conditions("conditions", "Conditions de location", "une condition", true), faq, finalCta(),
      section("otherServices", "Vos autres services", "crossServicesSection", [
        eyebrow, title(), intro,
        f("items", "Services", "liste", {
          min: 1, max: 3, one: "un service",
          fields: [
            f("titleStart", "Titre", "texte", { required: true, ideal: 25 }), f("titleItalic", "Suite du titre, en italique", "texte", { ideal: 25 }), f("eyebrow", "Petit texte au-dessus", "texte", { ideal: 40 }),
            f("description", "Texte", "long", { required: true, ideal: 200 }), words("tags", "Étiquettes"), f("ctaLabel", "Texte du bouton", "texte", { ideal: 25 }),
            f("ctaHref", "Page ouverte par le bouton", "choix", { options: opts({ "/mariage": "Mariages", "/entreprises": "Entreprises", "/realisations": "Réalisations", "/blog": "Blog", "/#contact": "Formulaire de contact" }) }),
          ],
        }),
      ]),
      sticky, google(),
    ],
  },
  {
    slug: "entreprises", name: "Entreprises", doc: "evenementPage", url: "/entreprises", group: "Pages", summary: "Vos offres pour les professionnels",
    sections: [
      hero(), lieux(true),
      section("packs", "Packs", "packsSection", [
        eyebrow, title(), intro, selectedPacks, f("showPrices", "Afficher les prix", "oui"), f("featuredBadgeLabel", "Étiquette du pack mis en avant", "texte", { ideal: 20 }),
        f("commitmentEyebrow", "Bandeau : petit titre", "texte", { ideal: 25 }), f("commitmentText", "Bandeau : ce qui est toujours inclus", "texte", { ideal: 90 }), f("reassuranceText", "Bandeau : phrase à droite", "texte", { ideal: 70 }),
      ], { more: packsMore }),
      section("budget", "Comment se construit le budget", "budgetSection", [
        eyebrow, title(), intro,
        f("items", "Explications", "liste", { one: "une explication", itemType: "budgetItem", fields: [f("title", "Titre", "texte", { ideal: 40 }), f("description", "Texte", "long", { ideal: 300 })] }),
        f("note", "Petite mention en bas", "texte", { ideal: 120 }),
      ]),
      conditions("scope", "Pourquoi vous choisir", "une raison", false), process("process", "Votre méthode"), caseStudies("portfolio"), finalCta(),
      section("qualificationForm", "Formulaire de demande", "qualificationFormSection", [
        eyebrow, title(), intro, words("eventTypes", "Types d'événement proposés"), words("locationOptions", "Lieux proposés"), words("serviceOptions", "Prestations à cocher"), words("budgetRanges", "Budgets proposés"),
        f("submitLabel", "Bouton d'envoi", "texte", { ideal: 35 }), f("successTitle", "Titre après l'envoi", "texte", { ideal: 20 }), f("successMessage", "Message après l'envoi", "long", { ideal: 150 }), f("consentText", "Phrase de consentement", "texte", { ideal: 110 }),
      ]),
      google(),
    ],
  },
  {
    slug: "mariages", name: "Mariages", doc: "mariagePage", url: "/mariage", group: "Pages", summary: "Cérémonies, thèmes, formules",
    sections: [
      hero(), trust,
      section("intro", "Votre approche", "aboutSection", [eyebrow, title({ required: true }), f("body", "Texte", "riche")]),
      ceremonies("ceremonies", "Cérémonies", true),
      section("packs", "Formules", "packsSection", [eyebrow, title(), intro, selectedPacks], { more: packsMore }),
      lieux(false),
      section("themes", "Thèmes de décoration", "themesSection", [
        eyebrow, title(), intro,
        f("items", "Thèmes", "liste", { min: 1, max: 8, one: "un thème", fields: [f("name", "Nom", "texte", { required: true, ideal: 20 }), f("description", "Texte", "long", { ideal: 180 }), f("image", "Photo", "photo"), words("tags", "Étiquettes")] }),
      ]),
      { ...carte, fields: [...carte.fields, f("cta", "Bouton", "bouton")] },
      caseStudies("portfolio"), testimonials,
      section("timeline", "Étapes de réservation", "timelineSection", [
        eyebrow, title(), intro,
        f("items", "Étapes", "liste", { min: 2, max: 10, one: "une étape", fields: [f("title", "Titre", "texte", { required: true, ideal: 40 }), f("when", "Moment", "texte", { required: true, ideal: 20 }), f("description", "Texte", "long", { ideal: 180 })] }),
      ]),
      conditions("conditions", "Conditions", "une condition", true), faq, finalCta(), sticky, google(),
    ],
  },
  {
    slug: "realisations", name: "Réalisations", doc: "realisationsPage", url: "/realisations", group: "Pages", summary: "Vos événements en photos", collection: REALISATIONS,
    sections: [
      hero(false), trust,
      root("galerie", "Galerie", [
        f("introText", "Texte d'introduction", "riche"), f("galleryEyebrow", "Petit texte au-dessus du titre", "texte", { ideal: 60 }), f("galleryTitle", "Titre de la galerie", "titre", { ideal: 50 }),
        f("filters", "Boutons de tri", "liste", { one: "un bouton de tri", fields: [f("label", "Texte", "texte", { required: true, ideal: 20 }), f("value", "Montre", "choix", { required: true, options: opts({ all: "Toutes les réalisations", mariage: "Mariages", ceremonie: "Cérémonies", pro: "Événements professionnels", famille: "Fêtes de famille", autre: "Autres" }) })] }),
      ]),
      caseStudies("caseStudies"), finalCta(), sticky, google(),
    ],
  },
  {
    slug: "blog", name: "Blog", doc: "blogPage", url: "/blog", group: "Pages", summary: "Vos articles", collection: ARTICLES,
    sections: [root("entete", "Haut de la page", [f("title", "Titre en haut de la page", "texte", { ideal: 50 }), intro]), finalCta("articleCta", "Invitation à la fin de chaque article"), google()],
  },
  { slug: "avis", name: "Avis", url: "/#testimonials", group: "Contenus", summary: "Ce que disent vos clients", sections: [], collection: AVIS },
  { slug: "questions", name: "Questions fréquentes", url: "/#faq", group: "Contenus", summary: "Les réponses affichées sur le site", sections: [], collection: QUESTIONS },
  { slug: "packs", name: "Packs", url: "/espace-events#packs", group: "Contenus", summary: "Contenu et prix de vos packs", sections: [], collection: PACKS },
  { slug: "prestations", name: "Prestations à la carte", url: "/mariage", group: "Contenus", summary: "Options et prix affichés", sections: [], collection: PRESTATIONS },
  {
    slug: "coordonnees", name: "Coordonnées et présentation", doc: "siteSettings", url: "/#contact", group: "Réglages", summary: "Téléphone, adresse, réseaux, à propos",
    sections: [
      root("contact", "Coordonnées", [
        f("phone", "Téléphone", "texte", { ideal: 20 }), f("email", "Adresse e-mail", "texte", { ideal: 50 }),
        f("address.street", "Rue", "texte", { ideal: 50 }), f("address.postalCode", "Code postal", "texte", { ideal: 5 }), f("address.city", "Ville", "texte", { ideal: 40 }),
      ]),
      { key: "social", title: "Réseaux sociaux", base: "social", fields: [
        f("items", "Réseaux", "liste", { one: "un réseau", fields: [
          f("label", "Nom affiché", "texte", { ideal: 20 }),
          f("platform", "Réseau", "choix", { required: true, options: opts({ instagram: "Instagram", tiktok: "TikTok", facebook: "Facebook", youtube: "YouTube", linkedin: "LinkedIn", pinterest: "Pinterest" }) }),
          f("url", "Adresse de la page", "lien", { required: true }),
        ] }),
      ] },
      { key: "founder", title: "Votre présentation", base: "founder", fields: [
        f("name", "Nom", "texte", { required: true, ideal: 30 }), f("role", "Fonction", "texte", { ideal: 50 }), f("photo", "Photo", "photo"), f("bio", "Présentation", "riche"), f("signatureName", "Signature", "texte", { ideal: 15 }),
      ] },
      root("bas", "Bas de toutes les pages", [f("footerTagline", "Texte sous le logo", "long", { ideal: 250 }), f("footerContactTitle", "Titre des coordonnées", "texte", { ideal: 20 }), f("footerCopyright", "Dernière ligne", "texte", { ideal: 60 })]),
    ],
  },
  legal("mentions-legales", "mentionsLegales", "Mentions légales", "/mentions-legales"),
  legal("confidentialite", "politiqueConfidentialite", "Confidentialité", "/politique-confidentialite"),
];

/**
 * Champs du site que le hub ne montre pas, et pourquoi. Un chemin couvre tout ce qu'il contient ; `*` remplace un nom de partie.
 */
export const PROTECTED: Record<string, string[]> = {
  // choix techniques : filtres automatiques, couleurs, variantes
  "*": ["*.filterByType", "*.scope", "*.filterByScope", "seo.ogImage", "seo.noindex"],
  homePage: ["hero.enabled", "leadMagnet", "sectionsOrder", "about.ctas", "universes.items.price"],
  mariagePage: ["gallery", "intro.image", "intro.ctas", "lieux.items.image", "themes.items.accentColor", "finalCta.image", "packs.showPrices", "packs.featuredBadgeLabel", "packs.commitmentEyebrow", "packs.commitmentText", "packs.reassuranceText"],
  evenementPage: [
    "trustBar", "intro", "usecases", "alacarte", "gallery", "timeline", "testimonials", "faq", "stickyCta", "process.cta", "scope.footnote", "finalCta.image",
    ...["company", "sector", "contactName", "role", "email", "phone", "eventType", "headcount", "period", "location", "schedule", "services", "budget", "objective", "notes"].map((x) => `qualificationForm.${x}Label`),
  ],
  espaceEventsPage: [
    "venue", "intro.image", "intro.ctas", "occasions.items.image", "notYetDecided.image", "finalCta.image", "alacarte.cta",
    ...["packs", "packsFiesta"].flatMap((p) => ["title", "showPrices", "featuredBadgeLabel", "commitmentEyebrow", "commitmentText", "reassuranceText"].map((x) => `${p}.${x}`)),
  ],
  realisationsPage: ["hero.image", "finalCta.image"],
  blogPage: ["eyebrow", "emptyStateTitle", "emptyStateMessage", "articleCta.image"],
  siteSettings: ["siteName", "tagline", "logo", "logoDark", "founder.signatureQuote", "headerNav", "headerCta", "phoneHref", "address.region", "address.country", "hours", "calendlyUrl", "footerColumns", "footerLegalLinks", "legal", "defaultOgImage", "defaultSeo"],
  mentionsLegales: [], politiqueConfidentialite: [],
  testimonial: ["source", "linkedRealisation", "order"],
  faqItem: ["order"],
  pack: ["slug", "level", "description", "image", "order"],
  service: ["description", "icon", "order"],
  realisation: ["slug", "alignment", "video"],
  post: ["slug", "readingTime", "wasAIAssisted"],
  category: ["title", "slug", "description"],
};

// ------------------------------------------------------------------------------------------------ recherche dans la table

export const COLLECTIONS: Collection[] = PAGES.flatMap((p) => (p.collection ? [p.collection] : []));
export const pageOf = (slug: string): SitePage | undefined => PAGES.find((p) => p.slug === slug);
export const collectionOf = (type: string): Collection | undefined => COLLECTIONS.find((c) => c.type === type);
export const isSingleton = (type: string): boolean => PAGES.some((p) => p.doc === type);
/** Tous les documents que le hub lit. Les catégories du blog servent seulement de choix. */
export const TYPES: string[] = [...PAGES.flatMap((p) => (p.doc ? [p.doc] : [])), ...COLLECTIONS.map((c) => c.type), "category"];

export const sectionsOf = (type: string): Section[] => PAGES.find((p) => p.doc === type)?.sections ?? collectionOf(type)?.sections ?? [];
export const fullPath = (s: Pick<Section, "base">, field: Pick<Field, "path">): string => (s.base ? `${s.base}.${field.path}` : field.path);
const SHOWN: Field = f("enabled", "Partie affichée sur le site", "oui");

/** Le champ à cette adresse, avec la partie qui le porte. */
export function findField(type: string, path: string): { section: Section; field: Field } | undefined {
  for (const s of sectionsOf(type)) {
    if (s.toggle && path === `${s.base}.enabled`) return { section: s, field: SHOWN };
    const field = s.fields.find((x) => fullPath(s, x) === path);
    if (field) return { section: s, field };
  }
  return path === "order" && collectionOf(type)?.sort === "order" ? { section: sectionsOf(type)[0], field: f("order", "Ordre d'affichage", "nombre") } : undefined;
}
