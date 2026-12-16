import { draftMode } from "next/headers";
import { NextResponse } from "next/server";

/**
 * Désactive le draft mode et redirige vers l'accueil (ou ?next=/chemin).
 * Appelé par le bouton "Quitter le preview" injecté par `<VisualEditing />`.
 */
export async function GET(request: Request) {
  const dm = await draftMode();
  dm.disable();
  const url = new URL(request.url);
  const nextParam = url.searchParams.get("next") ?? "/";
  return NextResponse.redirect(internalUrlOrRoot(nextParam, url.origin));
}

/**
 * Anti open-redirect. Un filtre sur le texte (`startsWith("//")`) ne suffit pas :
 * le parseur d'URL des navigateurs transforme `/\evil.example` et les variantes
 * avec tabulation ou saut de ligne (`/\t/evil.example`) en `//evil.example`,
 * donc en un autre site. On résout la valeur comme le ferait le navigateur et
 * on n'accepte que le résultat resté sur la même origine.
 *
 * On redirige vers l'URL déjà validée, jamais vers une chaîne relue : après
 * suppression des segments « . » et « .. », `/.//evil.example` donne le chemin
 * `//evil.example`, qui serait relu comme une adresse d'un autre site. Un chemin
 * qui commence par `//` est donc refusé.
 */
function internalUrlOrRoot(value: string, origin: string): URL {
  const root = new URL("/", origin);
  if (!value.startsWith("/")) return root;
  try {
    const resolved = new URL(value, origin);
    if (resolved.origin !== origin || resolved.pathname.startsWith("//")) return root;
    return resolved;
  } catch {
    return root;
  }
}
