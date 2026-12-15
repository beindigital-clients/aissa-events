"use client";

import { ArrowRight, RotateCcw } from "lucide-react";
import { Eyebrow } from "@/components/home/eyebrow";

/**
 * Contenu des pages d'erreur (`app/error.tsx` et `app/(site)/error.tsx`).
 *
 * Remplace l'écran anglais de Next (« This page couldn't load ») quand une page
 * plante pendant son rendu. Le texte reste volontairement générique : le message
 * et la trace de l'erreur ne sont jamais affichés au visiteur.
 *
 * `retry` (Next 16.3+) re-récupère le rendu serveur puis réinitialise la frontière.
 * `reset` seul rejouerait la même réponse en erreur : à ne pas utiliser ici.
 */
export function ErrorContent({ retry }: { retry: () => void }) {
  return (
    <section className="relative flex flex-1 items-center justify-center overflow-hidden px-6 py-24 sm:py-32">
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-1/2 size-[680px] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-60 blur-3xl"
        style={{
          background:
            "radial-gradient(circle, rgba(184,146,78,0.16) 0%, rgba(61,37,73,0.08) 45%, transparent 70%)",
        }}
      />

      <div className="relative mx-auto w-full max-w-[640px] animate-in fade-in-0 duration-700 text-center">
        <div className="flex justify-center">
          <Eyebrow align="center">Oups</Eyebrow>
        </div>

        {/* Seul ce bloc est annoncé par les lecteurs d'écran, pas les boutons. */}
        <div role="alert">
          <h1
            className="mt-8 font-serif text-[34px] leading-[1.1] tracking-[-0.02em] text-ink sm:text-[46px]"
            style={{ fontWeight: 300 }}
          >
            Une erreur est survenue
          </h1>

          <p className="mx-auto mt-5 max-w-[460px] font-sans text-[15px] leading-[1.7] text-ink-soft">
            Cette page n&apos;a pas pu s&apos;afficher. Ce n&apos;est pas de votre
            faute : essayez de la recharger, ou revenez à l&apos;accueil.
          </p>
        </div>

        <div className="mt-10 flex flex-col items-center justify-center gap-4 sm:flex-row">
          <button
            type="button"
            onClick={() => retry()}
            className="group inline-flex items-center gap-2 rounded-full bg-bordeaux px-7 py-4 font-sans text-[12px] font-medium uppercase tracking-[0.18em] text-cream transition-colors hover:bg-bordeaux-deep hover:shadow-[0_18px_42px_rgba(61,37,73,0.32)]"
          >
            <RotateCcw className="size-4" aria-hidden />
            Réessayer
          </button>

          {/* Lien classique, pas next/link : depuis « / », un <Link href="/"> ne change
              pas le chemin et la frontière d'erreur resterait affichée. Le rechargement
              complet sort toujours de l'erreur. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a
            href="/"
            className="group inline-flex items-center gap-2 rounded-full border border-bordeaux/30 px-7 py-4 font-sans text-[12px] font-medium uppercase tracking-[0.18em] text-bordeaux transition-colors hover:border-bordeaux hover:bg-bordeaux/5"
          >
            Retour à l&apos;accueil
            <ArrowRight
              className="size-4 transition-transform group-hover:translate-x-0.5"
              aria-hidden
            />
          </a>
        </div>
      </div>
    </section>
  );
}
