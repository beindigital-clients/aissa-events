# Comment le hub est construit

Application de gestion d'Aïssa Events : Next.js 16 (écrans), Convex (données et règles), Electron (fenêtre de bureau). Le site public est le
projet du dossier parent ; les deux ne partagent aucun code et se parlent par HTTP.

## Où va quoi

| Dossier | Contenu |
| --- | --- |
| `shared/` | Calculs purs, sans React ni Convex : argent, dates, catalogue, libellés et couleurs d'état. |
| `convex/schema.ts` | Toutes les tables. |
| `convex/model/` | Règles métier partagées. `engine.ts` : signature, factures, modification, annulation. `dossier.ts` : marge, états des lieux, prochaines actions. |
| `convex/<rubrique>.ts` | Ce qu'une rubrique lit et écrit. |
| `src/components/ui/` | Composants shadcn. |
| `src/components/kit/` | Pièces communes : en-tête, montants, champs, panneaux. |
| `src/components/shell/` | Menu, barre du haut, recherche, aide. |
| `src/features/<rubrique>/` | Composants d'une rubrique. La page dans `src/app/(hub)/` reste mince. |
| `tests/`, `e2e/` | Tests des règles (Vitest) et parcours dans le navigateur (Playwright). |
| `desktop/` | Application Mac et Windows. |

## Règles

**Données**
- Une fonction pour l'application importe `query`, `mutation`, `action` de `convex/lib/functions.ts` : la personne connectée est vérifiée et lue dans `ctx.user`. Les pages publiques utilisent `publicQuery`, `publicMutation`, `publicAction`, vérifient elles-mêmes leur lien secret et limitent les appels (`limit`).
- Une mutation rend sa valeur ; le garde ajoute `undoId`. Côté écran, `useSave(api.x.y).run(args, "Message.")` affiche le message avec « Annuler » et montre les erreurs. Jamais `useMutation` directement.
- Une erreur attendue se lève avec `fail("Phrase complète.")`. Contrôler dans la mutation tout ce que l'écran contrôle.
- Montants : centimes entiers. Ventes TTC, coûts hors taxes. Jours : `AAAA-MM-JJ`, heure de Paris.
- Le devis signé, l'événement, les factures et les commandes restent d'accord : passer par `model/engine.ts`, ne pas réécrire ses effets.
- Une facture émise ne change plus. Une fiche citée ailleurs s'archive.
- Deux rôles. L'équipe fait le travail de tous les jours et voit les coûts utiles aux commandes et au catalogue. `requireAdmin` réserve à l'administration : finances, marges, bilans et dépenses, réglages, accès, mise en ligne du site, annulation d'un événement signé, coûts du catalogue. Le serveur ne renvoie pas ce que la personne ne doit pas lire, et l'écran ne lui propose pas ce qui serait refusé. `tests/securite.test.ts` tient la liste des fonctions ouvertes sans compte et celle des fonctions réservées.
- Un texte saisi passe par `clean` ou `optional`, un montant par `money`.
- Après l'ajout d'un fichier dans `convex/` : `pnpm codegen`.

**Écrans**
- Construire avec `components/kit`, puis `components/ui`. Formulaires : `FieldGroup`, `Field`, `FieldLabel`, erreur sous le champ. Un bouton principal par écran.
- Fiche ou création : `Panel`. Son ouverture vient de l'adresse (`?fiche=<id>`, `?nouveau=1`) pour que la recherche, le menu « Créer » et le bouton Retour fonctionnent. Dossier complet : page à part, avec `<Crumb label=… />`.
- Chaque liste a son attente (`Rows`), son état vide (`EmptyState`) et sa recherche sans résultat.
- Petit écran : rien ne déborde à 390 px. Une table se présente en lignes empilées ou défile dans son cadre. « Agrandir le texte » porte la base à 20 px : tailles en rem, pas de hauteur fixe autour d'un texte.
- Couleurs : seulement les jetons (`bg-card`, `text-muted-foreground`, variantes de `Badge`).
- Textes : vouvoiement, phrases courtes, aucun mot technique. Un bouton dit ce qui se passe (« Envoyer le devis »), le message qui suit le confirme (« Devis envoyé. »). On dit « Espace Events », jamais « la salle ».

## Mettre en ligne

Avant d'ouvrir le hub sur une adresse publique, ajouter la variable Convex `SETUP_CODE` : sans elle, la première personne qui ouvre l'adresse crée le compte d'administration. Elle peut être retirée ensuite.

## Essayer et vérifier

- `pnpm essai` : toute l'application avec des données fictives, sans compte. Connexion : aissa@example.com, `essai-hub-2027`.
- `ESSAI_CONVEX_PORT=3211 pnpm essai --serveur` : d'autres données à côté, sur http://e3211.localhost:3100. `POST /__reset {"seed":"seed:demo"}` les remet à zéro, `GET /__mail` liste les messages partis, `POST /__run {path, kind, args}` appelle une fonction. À relancer après un changement dans `convex/` ou `shared/`.
- `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm e2e`.

L'essai fait tourner les vraies fonctions sur une base en mémoire (`convex-test`). Il ne remplace pas une vérification sur un vrai projet Convex.
