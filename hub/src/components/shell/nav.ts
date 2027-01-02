import { BoxesIcon, CalendarDaysIcon, ChartNoAxesColumnIcon, ContactIcon, FileTextIcon, GlobeIcon, HouseIcon, InboxIcon, PackageIcon, ShoppingCartIcon, UsersIcon, type LucideIcon } from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  count?: "demandes" | "achats" | "materiel";
  /** Réservé à l'administration : absent du menu et de la recherche des autres. */
  admin?: true;
  /** Aide affichée par le bouton « Aide » : trois phrases au plus. */
  help: string;
}
export const NAV: { title?: string; items: NavItem[] }[] = [
  {
    items: [
      { href: "/", label: "Accueil", icon: HouseIcon, help: "L'accueil rassemble ce qui demande votre attention aujourd'hui. Chaque ligne a un bouton qui mène à l'action. En bas, vous voyez les week-ends libres de l'Espace Events." },
      { href: "/demandes", label: "Demandes", icon: InboxIcon, count: "demandes", help: "Les messages du site arrivent ici. Choisissez une personne, répondez-lui, puis proposez une visite ou préparez son devis." },
      { href: "/evenements", label: "Événements", icon: CalendarDaysIcon, help: "Le calendrier montre le mois. Cliquez sur un événement pour ouvrir son dossier : il vous dit toujours quoi faire ensuite, de la signature au bilan." },
    ],
  },
  {
    title: "Ventes",
    items: [
      { href: "/clients", label: "Clients", icon: UsersIcon, help: "Vos clients, leurs coordonnées, leurs devis et leurs factures. Cliquez sur un nom pour ouvrir sa fiche." },
      { href: "/catalogue", label: "Catalogue", icon: BoxesIcon, help: "Toutes vos prestations, avec leur prix de vente et leur coût. Ces lignes servent à composer les devis." },
      { href: "/devis", label: "Devis et factures", icon: FileTextIcon, help: "Le client signe le devis et le contrat en ligne. L'événement, les factures et les commandes se créent alors tout seuls." },
    ],
  },
  {
    title: "Achats",
    items: [
      { href: "/prestataires", label: "Prestataires", icon: ContactIcon, help: "Votre carnet de prestataires. Cliquez sur un nom pour voir ses tarifs, ses missions et ses documents." },
      { href: "/achats", label: "Achats", icon: ShoppingCartIcon, count: "achats", help: "Chaque commande suit cinq étapes : à envoyer, envoyée, confirmée, facture reçue, payée. Le bouton de droite fait passer à la suivante." },
      { href: "/materiel", label: "Matériel", icon: PackageIcon, count: "materiel", help: "Le tableau compare ce que vous possédez et ce que chaque événement demande. Un manque est signalé, avec la possibilité de louer." },
    ],
  },
  {
    title: "Gestion",
    items: [
      { href: "/finances", admin: true, label: "Finances", icon: ChartNoAxesColumnIcon, help: "Les entrées, les sorties et la marge de chaque événement, calculées à partir des devis, des factures et des commandes." },
      { href: "/site", label: "Mon site", icon: GlobeIcon, help: "Choisissez une page, modifiez un texte ou une photo, puis mettez en ligne. Une version précédente peut toujours être restaurée." },
    ],
  },
];
export const SETTINGS_HELP = "Vos coordonnées, vos conditions, votre contrat et les accès. Ces réglages remplissent les prochains devis : ceux déjà envoyés ne changent pas.";
export const navFor = (admin: boolean) => NAV.map((g) => ({ ...g, items: g.items.filter((i) => admin || !i.admin) }));
export const allNav = NAV.flatMap((g) => g.items);
export const activeNav = (path: string): NavItem | undefined => allNav.find((i) => (i.href === "/" ? path === "/" : path === i.href || path.startsWith(`${i.href}/`)));
