"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Eyebrow } from "@/components/home/eyebrow";
import { renderInlineItalic } from "@/lib/sanity/text";
import { resolveCta } from "@/lib/sanity/cta";
import type { RealisationsPageQueryResult } from "@/sanity.types";

type HeroData = NonNullable<RealisationsPageQueryResult>["hero"];

/**
 * Entrée du hero : animations CSS (`.hero-rise`, cf. globals.css) lancées dès le
 * premier rendu, sans attendre l'hydratation (PERF-001). `delay` en secondes.
 */
const rise = (delay: number) =>
  ({ "--rise-delay": `${delay}s` }) as React.CSSProperties;

export function RealisationsHero({
  data,
  hasCaseStudies = true,
}: {
  data?: HeroData;
  /** Faux quand la section « études de cas » n'est pas affichée : le lien vers `#etudes-de-cas` serait mort (INT-009). */
  hasCaseStudies?: boolean;
}) {
  if (data?.enabled === false) return null;
  if (!data?.title) return null;

  const eyebrow = data?.eyebrow;
  const title = data.title;
  const subtitle = data?.subtitle;

  const ctas = (data?.ctas ?? [])
    .map((c) => resolveCta(c))
    .filter((c): c is NonNullable<typeof c> => c !== null);

  return (
    <section className="relative pt-10 pb-16 sm:pt-28 sm:pb-20">
      <div className="mx-auto max-w-[1440px] px-6 sm:px-14">
        <nav
          className="hero-rise mb-8 font-mono text-[10px] uppercase tracking-[0.22em] text-muted-ink"
          aria-label="Fil d'Ariane"
        >
          <Link href="/" className="transition-colors hover:text-bordeaux">
            Accueil
          </Link>
          <span className="mx-3">/</span>
          Réalisations
        </nav>

        <div className="grid items-end gap-10 lg:grid-cols-[1fr_1fr] lg:gap-20">
          <div>
            {eyebrow && (
              <div className="hero-rise mb-8" style={rise(0)}>
                <Eyebrow>{eyebrow}</Eyebrow>
              </div>
            )}

            <h1
              className="hero-rise font-serif text-[clamp(44px,16vw,56px)] leading-[0.92] tracking-[-0.04em] text-ink sm:text-[80px] lg:text-[112px]"
              style={{ ...rise(0.05), fontWeight: 300 }}
            >
              {title.split("\n").map((line, i, arr) => (
                <span key={i}>
                  {renderInlineItalic(line, {
                    italicClassName: "font-normal italic text-bordeaux",
                  })}
                  {i < arr.length - 1 && <br />}
                </span>
              ))}
            </h1>
          </div>

          <div className="hero-rise" style={rise(0.1)}>
            {subtitle && (
              <p
                className="max-w-[480px] font-serif text-[19px] italic leading-[1.55] text-ink-soft sm:text-[22px]"
                style={{ fontWeight: 300 }}
              >
                {subtitle}
              </p>
            )}
            {ctas.length > 0 ? (
              <div className="mt-7 flex flex-wrap items-center gap-4">
                {ctas.map((cta, i) => {
                  const isPrimary =
                    i === 0 &&
                    cta.variant !== "secondary" &&
                    cta.variant !== "ghost";
                  return (
                    <a
                      key={cta.href + cta.label}
                      href={cta.href}
                      target={cta.external ? "_blank" : undefined}
                      rel={cta.external ? "noopener noreferrer" : undefined}
                      className={
                        isPrimary
                          ? "group inline-flex items-center gap-2 rounded-full bg-bordeaux px-7 py-4 font-sans text-[12px] font-medium uppercase tracking-[0.18em] text-cream transition-all hover:-translate-y-0.5 active:translate-y-0 hover:bg-bordeaux-deep hover:shadow-[0_12px_32px_rgba(61,37,73,0.3)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bordeaux focus-visible:ring-offset-2 focus-visible:ring-offset-cream"
                          : "inline-flex items-center gap-2 rounded-full border border-ink px-7 py-4 font-sans text-[12px] font-medium uppercase tracking-[0.18em] text-ink transition-all hover:-translate-y-0.5 active:translate-y-0 hover:bg-ink hover:text-cream focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-bordeaux focus-visible:ring-offset-2 focus-visible:ring-offset-cream"
                      }
                    >
                      {cta.label}
                      {isPrimary && (
                        <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
                      )}
                    </a>
                  );
                })}
              </div>
            ) : (
              <div className="mt-7 flex items-center gap-6 border-t border-[var(--rule)] pt-6">
                <a
                  href="#galerie"
                  className="font-mono text-[11px] uppercase tracking-[0.22em] text-bordeaux underline-offset-4 hover:underline"
                >
                  Parcourir la galerie ↓
                </a>
                {hasCaseStudies && (
                  <>
                    <span className="text-muted-ink/40">·</span>
                    <a
                      href="#etudes-de-cas"
                      className="font-mono text-[11px] uppercase tracking-[0.22em] text-bordeaux underline-offset-4 hover:underline"
                    >
                      Lire les études de cas ↓
                    </a>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
