# Mettre le hub en service

Il faut un compte Convex, un projet Vercel, un compte Resend et un jeton Sanity. Comptez une première mise en service sur un projet Convex de test avant la vraie.

## 1. Convex (données)

1. Créer un projet sur convex.dev, puis dans `hub/` : `npx convex dev --once` pour le relier, `npx convex deploy` pour la production.
2. Renseigner les variables du déploiement (tableau de bord, *Settings*, *Environment Variables*) :

| Variable | Rôle |
| --- | --- |
| `APP_URL` | Adresse du hub, sans barre finale. Sert aux liens des e-mails. |
| `SETUP_CODE` | Code demandé à la création du premier compte. Obligatoire en ligne. |
| `RESEND_API_KEY`, `EMAIL_FROM` | Envoi des e-mails. Exemple d'expéditeur : `Aïssa Events <contact@aissaevents.com>`, domaine vérifié dans Resend. Sans elles, chaque message est à copier et envoyer soi-même. |
| `HUB_INTAKE_SECRET` | Mot de passe partagé avec le site, 32 caractères au moins (`openssl rand -hex 32`). |
| `SANITY_PROJECT_ID`, `SANITY_DATASET`, `SANITY_WRITE_TOKEN` | Modification du site. Le jeton a le droit *Editor*. |
| `SITE_URL`, `SITE_REVALIDATE_SECRET` | Adresse du site et même valeur que `SANITY_REVALIDATE_SECRET` côté site. |

Ne pas définir `MAIL_CAPTURE_URL` ni `SANITY_API_URL` : elles servent aux essais.

## 2. Application (Vercel)

Nouveau projet sur le même dépôt, *Root Directory* `hub`, commande de construction `npx convex deploy --cmd 'pnpm build'`, variable `CONVEX_DEPLOY_KEY`. `NEXT_PUBLIC_CONVEX_URL` est alors remplie par Convex. Le projet du site ne change pas.

## 3. Lien avec le site

Dans le projet Vercel du site : `HUB_INTAKE_URL` = `https://<déploiement>.convex.site/site/demande` et `HUB_INTAKE_SECRET`, même valeur que dans Convex. Les formulaires et l'assistante WhatsApp remplissent alors « Demandes ». Sans ces variables, le site fonctionne comme avant.

## 4. Premier jour

Ouvrir le hub, créer le compte d'Aïssa avec le code, puis suivre le guide de l'accueil : coordonnées, contrat, catalogue 2026. Le contrat type et les mentions des factures sont à faire relire par un juriste et par le comptable. Les coûts et les quantités de matériel se renseignent ensuite : ils servent au calcul des marges et des manques.

Premier essai de « Mon site » : changer un petit texte, le mettre en ligne, vérifier, puis revenir en arrière par l'historique.

## 5. Application Mac et Windows

```bash
cd hub/desktop
npm install
HUB_URL=https://adresse-du-hub npm run dist   # fichiers dans release/
```

Le fichier Mac se fabrique sur un Mac, celui de Windows sur Windows. Sans certificat Apple ou Microsoft, l'ordinateur demande une confirmation à la première ouverture (Mac : *Réglages Système*, *Confidentialité et sécurité*, *Ouvrir quand même*). L'application affiche le hub en ligne : elle n'a pas besoin d'être réinstallée à chaque amélioration.

## À vérifier sur le vrai service

Tout a été essayé sur une base en mémoire. Avant de donner le hub à Aïssa, refaire une fois sur le projet de test : connexion, envoi d'un devis, signature depuis un téléphone, photo d'état des lieux, réception d'une demande du site, mise en ligne d'un texte.
