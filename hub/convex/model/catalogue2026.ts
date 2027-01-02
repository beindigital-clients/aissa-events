/**
 * Catalogue 2026 d'Aïssa Events : noms, unités et prix de vente repris de `app/catalogue/catalogue-body.ts`. Les champs `demo*` (coûts,
 * prestataires) sont inventés : seules les données de démonstration les utilisent.
 */
export interface StartItem {
  key: string;
  name: string;
  category: string;
  unit: string;
  priceCents: number;
  demoCostCents: number;
  source: "maison" | "stock" | "prestataire";
  demoVendor?: string;
  description?: string;
  components?: [string, number][];
  internal?: boolean;
}

export const CATALOGUE_2026: StartItem[] = [
  {key: "cel1", name: "Célébration Classic", category: "Packs", unit: "forfait", priceCents: 125000, demoCostCents: 0, source: "maison", description: "Lieu équipé pour une cérémonie assise, jusqu'à 50 personnes, 12 heures.", components: [["salle",1],["menage",1],["sono",1],["chaise",50],["tabrect",8]]},
  {key: "cel2", name: "Célébration Premium", category: "Packs", unit: "forfait", priceCents: 159000, demoCostCents: 0, source: "maison", description: "Le pack Classic, avec les tables décorées et le coin mariés.", components: [["salle",1],["menage",1],["sono",1],["chaise",50],["tabrect",8],["decotable",6],["coin",1],["colonne",3]]},
  {key: "cel3", name: "Célébration Prestige", category: "Packs", unit: "forfait", priceCents: 188000, demoCostCents: 0, source: "maison", description: "Le pack Premium, avec vaisselle, verrière et terrasse décorées, présence le jour J.", components: [["salle",1],["menage",1],["sono",1],["chaise",50],["tabrect",8],["decotable",6],["coin",1],["colonne",3],["vaisselle",50],["decoverriere",1],["coord",1]]},
  {key: "fes1", name: "Festivité Classic", category: "Packs", unit: "forfait", priceCents: 100000, demoCostCents: 0, source: "maison", description: "Lieu équipé pour une fête debout, jusqu'à 50 personnes, 12 heures.", components: [["salle",1],["menage",1],["sono",1],["mange",8],["tabrect",3]]},
  {key: "fes2", name: "Festivité Fiesta", category: "Packs", unit: "forfait", priceCents: 129000, demoCostCents: 0, source: "maison", description: "Le pack Festivité Classic, avec l'arche de ballons et les colonnes.", components: [["salle",1],["menage",1],["sono",1],["mange",8],["tabrect",3],["archeb",1],["colonne",3]]},
  {key: "fes3", name: "Festivité Ambiance", category: "Packs", unit: "forfait", priceCents: 175000, demoCostCents: 0, source: "maison", description: "Le pack Fiesta, avec DJ pendant 4 heures et coordination.", components: [["salle",1],["menage",1],["sono",1],["mange",8],["tabrect",3],["archeb",1],["colonne",3],["dj",1],["coord",1]]},
  {key: "sem", name: "Location, lundi au jeudi", category: "Location", unit: "soirée", priceCents: 35000, demoCostCents: 0, source: "maison", description: "18 h à 2 h, sans prestation.", components: [["salle",1],["menage",1],["sono",1]]},
  {key: "ven", name: "Location, vendredi", category: "Location", unit: "soirée", priceCents: 62000, demoCostCents: 0, source: "maison", description: "17 h à 5 h, sans prestation.", components: [["salle",1],["menage",1],["sono",1]]},
  {key: "sam", name: "Location, samedi", category: "Location", unit: "12 h", priceCents: 79000, demoCostCents: 0, source: "maison", description: "12 heures, sans prestation.", components: [["salle",1],["menage",1],["sono",1]]},
  {key: "dim", name: "Location, dimanche", category: "Location", unit: "10 h", priceCents: 62000, demoCostCents: 0, source: "maison", description: "10 h à 20 h ou 12 h à 22 h.", components: [["salle",1],["menage",1],["sono",1]]},
  {key: "fer", name: "Location, jour férié", category: "Location", unit: "soirée", priceCents: 90000, demoCostCents: 0, source: "maison", description: "15 h à 5 h. 1 000 € le 31 décembre.", components: [["salle",1],["menage",1],["sono",1]]},
  {key: "hsup", name: "Heure supplémentaire", category: "Location", unit: "heure", priceCents: 10000, demoCostCents: 2500, source: "maison", description: "Au-delà de la durée prévue."},
  {key: "chaise", name: "Chaise Napoléon", category: "Mobilier et vaisselle", unit: "pièce", priceCents: 400, demoCostCents: 40, source: "stock"},
  {key: "tabrect", name: "Table rectangle", category: "Mobilier et vaisselle", unit: "pièce", priceCents: 1000, demoCostCents: 100, source: "stock"},
  {key: "tabronde", name: "Table ronde", category: "Mobilier et vaisselle", unit: "pièce", priceCents: 1200, demoCostCents: 100, source: "stock"},
  {key: "mange", name: "Mange-debout", category: "Mobilier et vaisselle", unit: "pièce", priceCents: 800, demoCostCents: 100, source: "stock"},
  {key: "nappe", name: "Nappe juponnée", category: "Mobilier et vaisselle", unit: "pièce", priceCents: 1000, demoCostCents: 350, source: "stock", description: "Lavage et repassage compris."},
  {key: "napmange", name: "Nappe de mange-debout", category: "Mobilier et vaisselle", unit: "pièce", priceCents: 800, demoCostCents: 300, source: "stock", description: "Lavage et repassage compris."},
  {key: "housse", name: "Housse de chaise blanche", category: "Mobilier et vaisselle", unit: "pièce", priceCents: 200, demoCostCents: 80, source: "stock"},
  {key: "vaisselle", name: "Ensemble vaisselle", category: "Mobilier et vaisselle", unit: "personne", priceCents: 300, demoCostCents: 60, source: "stock", description: "Mise en place comprise."},
  {key: "coupe", name: "Coupe à champagne", category: "Mobilier et vaisselle", unit: "pièce", priceCents: 50, demoCostCents: 10, source: "stock"},
  {key: "decotable", name: "Décoration de table", category: "Décoration", unit: "table", priceCents: 5500, demoCostCents: 2200, source: "prestataire", demoVendor: "fleurs", description: "Chic, Bohème, Orientale ou Afro Chic. Chemin de table et fleurs au choix."},
  {key: "coin", name: "Coin mariés", category: "Décoration", unit: "forfait", priceCents: 15000, demoCostCents: 4000, source: "prestataire", demoVendor: "fleurs", description: "Canapé drapé, arche fleurie, 4 bougeoirs, 2 tables basses."},
  {key: "archeb", name: "Arche de ballons", category: "Décoration", unit: "forfait", priceCents: 18000, demoCostCents: 6500, source: "prestataire", demoVendor: "ballons", description: "Forme au choix, happy birthday lumineux, fond décoratif."},
  {key: "ballon", name: "25 ballons à l'hélium", category: "Décoration", unit: "lot", priceCents: 6000, demoCostCents: 2800, source: "prestataire", demoVendor: "ballons"},
  {key: "chiffre", name: "Chiffre lumineux", category: "Décoration", unit: "pièce", priceCents: 3000, demoCostCents: 200, source: "stock"},
  {key: "colonne", name: "Colonne décorative", category: "Décoration", unit: "pièce", priceCents: 1000, demoCostCents: 100, source: "stock"},
  {key: "decoverriere", name: "Décoration verrière et terrasse", category: "Décoration", unit: "forfait", priceCents: 18000, demoCostCents: 6000, source: "prestataire", demoVendor: "fleurs"},
  {key: "sono", name: "Enceinte JBL et micro", category: "Son et lumière", unit: "forfait", priceCents: 10000, demoCostCents: 400, source: "stock"},
  {key: "regie", name: "Deux enceintes, régie et micro", category: "Son et lumière", unit: "forfait", priceCents: 15000, demoCostCents: 2000, source: "stock"},
  {key: "lumiere", name: "Lumière d'ambiance", category: "Son et lumière", unit: "pièce", priceCents: 5000, demoCostCents: 300, source: "stock"},
  {key: "dj", name: "DJ professionnel", category: "Son et lumière", unit: "soirée", priceCents: 40000, demoCostCents: 28000, source: "prestataire", demoVendor: "dj", description: "À partir de 400 €, 4 heures."},
  {key: "orga", name: "Organisation de l'événement", category: "Personnel", unit: "forfait", priceCents: 50000, demoCostCents: 9000, source: "maison", description: "Cadrage, planning, suivi des prestataires, présence."},
  {key: "coord", name: "Coordination le jour J", category: "Personnel", unit: "service", priceCents: 25000, demoCostCents: 12000, source: "prestataire", demoVendor: "extras"},
  {key: "serveur", name: "Serveur", category: "Personnel", unit: "service", priceCents: 15000, demoCostCents: 9800, source: "prestataire", demoVendor: "extras"},
  {key: "hotesse", name: "Hôte ou hôtesse d'accueil", category: "Personnel", unit: "service", priceCents: 10000, demoCostCents: 6600, source: "prestataire", demoVendor: "extras"},
  {key: "traiteur", name: "Traiteur", category: "Traiteur et sécurité", unit: "personne", priceCents: 3000, demoCostCents: 1900, source: "prestataire", demoVendor: "traiteur", description: "Buffet, cocktail ou repas assis."},
  {key: "agent", name: "Agent de sécurité", category: "Traiteur et sécurité", unit: "service", priceCents: 13000, demoCostCents: 9200, source: "prestataire", demoVendor: "secu"},
  {key: "menage", name: "Ménage de fin d'événement", category: "Traiteur et sécurité", unit: "forfait", priceCents: 12000, demoCostCents: 7000, source: "prestataire", demoVendor: "menage"},
  {key: "salle", name: "Charges du lieu", category: "Location", unit: "jour", priceCents: 0, demoCostCents: 14000, source: "maison", internal: true},
];

/** Quantités, casse et rangement inventés : à remplacer par l'inventaire réel. */
export const DEMO_STOCK: Record<string, [number, number, string]> = {"chaise":[60,2,"Réserve A"],"tabrect":[12,0,"Réserve A"],"tabronde":[8,1,"Réserve A"],"mange":[10,0,"Réserve A"],"nappe":[14,0,"Lingerie"],"napmange":[14,0,"Lingerie"],"housse":[60,5,"Lingerie"],"vaisselle":[60,3,"Cuisine"],"coupe":[80,6,"Cuisine"],"colonne":[9,0,"Réserve B"],"chiffre":[12,1,"Réserve B"],"lumiere":[6,0,"Réserve B"],"sono":[2,0,"Réserve B"],"regie":[1,0,"Réserve B"]};

export const DEMO_VENDORS = [
 {
  "key": "traiteur",
  "name": "Traiteur Exemple",
  "trade": "Traiteur",
  "phone": "01 99 00 23 45",
  "city": "Torcy (77)",
  "rating": 4.7,
  "depositTerms": "30 % à la commande",
  "payTerms": "30 jours",
  "leadTime": "Commande 15 jours avant",
  "notes": "Propose un menu sans porc et un menu végétarien. Arrive 2 h avant le service.",
  "contract": true,
  "insuranceOk": true
 },
 {
  "key": "dj",
  "name": "DJ Exemple",
  "trade": "Musique",
  "phone": "06 39 98 23 45",
  "city": "Paris (75)",
  "rating": 4.9,
  "depositTerms": "Aucun",
  "payTerms": "Le soir même",
  "leadTime": "Commande 30 jours avant",
  "notes": "Répertoire afro, oriental, variété. Vient avec ses platines.",
  "contract": true,
  "insuranceOk": true
 },
 {
  "key": "fleurs",
  "name": "Fleurs Exemple",
  "trade": "Décoration",
  "phone": "01 99 00 34 56",
  "city": "Noisiel (77)",
  "rating": 4.5,
  "depositTerms": "50 % à la commande",
  "payTerms": "15 jours",
  "leadTime": "Commande 10 jours avant",
  "notes": "Installe la veille à partir de 17 h. Reprend les supports le lendemain.",
  "contract": true,
  "insuranceOk": false
 },
 {
  "key": "ballons",
  "name": "Ballons Exemple",
  "trade": "Décoration",
  "phone": "06 39 98 34 56",
  "city": "Émerainville (77)",
  "rating": 4.6,
  "depositTerms": "Aucun",
  "payTerms": "15 jours",
  "leadTime": "Commande 7 jours avant",
  "notes": "Montage sur place, compter 1 h 30.",
  "contract": false,
  "insuranceOk": true
 },
 {
  "key": "extras",
  "name": "Extras Exemple",
  "trade": "Personnel",
  "phone": "01 99 00 45 67",
  "city": "Champs-sur-Marne (77)",
  "rating": 4.3,
  "depositTerms": "Aucun",
  "payTerms": "30 jours",
  "leadTime": "Réservation 10 jours avant",
  "notes": "Serveurs, hôtesses et coordinatrices. Tenue noire fournie.",
  "contract": true,
  "insuranceOk": true
 },
 {
  "key": "menage",
  "name": "Ménage Exemple",
  "trade": "Entretien",
  "phone": "01 99 00 56 78",
  "city": "Pontault-Combault (77)",
  "rating": 4.4,
  "depositTerms": "Aucun",
  "payTerms": "30 jours",
  "leadTime": "Commande 3 jours avant",
  "notes": "Passe le lendemain à 8 h. A un double des clés.",
  "contract": true,
  "insuranceOk": true
 },
 {
  "key": "secu",
  "name": "Sécurité Exemple",
  "trade": "Sécurité",
  "phone": "01 99 00 67 89",
  "city": "Lognes (77)",
  "rating": 4.2,
  "depositTerms": "Aucun",
  "payTerms": "30 jours",
  "leadTime": "Commande 7 jours avant",
  "notes": "",
  "contract": false,
  "insuranceOk": true
 },
 {
  "key": "loueur",
  "name": "Location Exemple",
  "trade": "Matériel",
  "phone": "01 99 00 78 90",
  "city": "Croissy-Beaubourg (77)",
  "rating": 4.1,
  "depositTerms": "Aucun",
  "payTerms": "À la livraison",
  "leadTime": "Commande 5 jours avant",
  "notes": "Complément de mobilier en cas de manque. Livraison comprise dès 100 €.",
  "contract": false,
  "insuranceOk": true
 }
];
