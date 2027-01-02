// les titres du site ont des mots en italique : la police de titre droite ne suffit pas
import "@fontsource-variable/fraunces/wght-italic.css";
import { SiteShell } from "@/features/site/site-screen";

export default function Layout({ children }: { children: React.ReactNode }) {
  return <SiteShell>{children}</SiteShell>;
}
