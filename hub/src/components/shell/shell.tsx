"use client";

import { Fragment, useEffect, useState, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useConvexAuth, useQuery } from "convex/react";
import { ALargeSmallIcon, CircleHelpIcon, LogOutIcon, PlusIcon, SearchIcon, SettingsIcon, WifiOffIcon } from "lucide-react";
import { api } from "@convex/_generated/api";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarTrigger, useSidebar } from "@/components/ui/sidebar";
import { Spinner } from "@/components/ui/spinner";
import { Initials } from "@/components/kit";
import { cn } from "@/lib/utils";
import { useSession } from "@/lib/auth-client";
import { getSession, setSession } from "@/lib/auth-store";
import { useSave } from "@/lib/save";
import { useConnected } from "@/lib/connection";
import { ConvexHttpClient } from "convex/browser";
import { convexUrl } from "@/lib/auth-client";
import { CrumbProvider, useCrumbLabel } from "./crumb";
import { SETTINGS_HELP, activeNav, navFor } from "./nav";
import { SearchDialog } from "./search";

const CREATE = [
  { label: "Nouveau devis", href: "/devis/nouveau" },
  { label: "Nouvelle demande", href: "/demandes?nouveau=1" },
  { label: "Nouveau client", href: "/clients?nouveau=1" },
  { label: "Nouvelle commande", href: "/achats?nouveau=1" },
  { label: "Nouvelle prestation", href: "/catalogue?nouveau=1" },
  { label: "Nouveau prestataire", href: "/prestataires?nouveau=1" },
];

/** Cadre de l'application : réservé aux personnes connectées. */
export function Shell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const { session, ready } = useSession();
  const { isAuthenticated } = useConvexAuth();
  useEffect(() => {
    if (ready && !session) router.replace(path === "/" ? "/connexion" : `/connexion?suite=${encodeURIComponent(path)}`);
  }, [ready, session, router, path]);
  if (!session || !isAuthenticated) return <Waiting />;
  return <Frame>{children}</Frame>;
}

const Waiting = () => (
  <div className="grid min-h-svh place-items-center">
    <Spinner className="size-6 text-muted-foreground" />
  </div>
);

function Frame({ children }: { children: ReactNode }) {
  const me = useQuery(api.auth.me, {});
  const [searching, setSearching] = useState(false);
  const [helping, setHelping] = useState(false);
  const path = usePathname();
  const large = me?.largeText ?? false;
  useEffect(() => {
    document.documentElement.toggleAttribute("data-large-text", large);
  }, [large]);
  if (!me) return <Waiting />;
  const help = path.startsWith("/reglages") ? SETTINGS_HELP : activeNav(path)?.help;
  return (
    <CrumbProvider>
      <SidebarProvider>
        <a href="#contenu" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-card focus:px-4 focus:py-2 focus:shadow-md">Aller au contenu</a>
        <Menu me={me} />
        <SidebarInset id="contenu" tabIndex={-1} className="min-w-0 outline-none">
          <div className="sticky top-0 z-20 flex h-16 items-center gap-2 border-b bg-background/95 px-4 backdrop-blur-sm sm:px-8">
            <SidebarTrigger className="-ml-2 md:hidden" />
            <Where />
            <div className="ml-auto flex items-center gap-2">
              <Button variant="outline" onClick={() => setSearching(true)} className="text-muted-foreground max-sm:size-10 max-sm:justify-center max-sm:p-0! xl:w-64 xl:justify-start" aria-label="Rechercher">
                <SearchIcon data-icon="inline-start" />
                <span className="max-sm:hidden">Rechercher</span>
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" aria-label="Créer" className="max-sm:size-10 max-sm:p-0!"><PlusIcon data-icon="inline-start" /><span className="max-sm:hidden">Créer</span></Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuGroup>
                    {CREATE.map((c) => <DropdownMenuItem key={c.href} asChild><Link href={c.href}>{c.label}</Link></DropdownMenuItem>)}
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
              <Button variant="ghost" size="icon" aria-label="Aide" onClick={() => setHelping(true)} disabled={!help}><CircleHelpIcon /></Button>
            </div>
          </div>
          <Offline />
          {children}
        </SidebarInset>
        <SearchDialog admin={me.role === "admin"} open={searching} onOpenChange={setSearching} />
        <Dialog open={helping} onOpenChange={setHelping}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{path.startsWith("/reglages") ? "Réglages" : activeNav(path)?.label}</DialogTitle>
              <DialogDescription className="text-base leading-relaxed text-foreground">{help}</DialogDescription>
            </DialogHeader>
          </DialogContent>
        </Dialog>
      </SidebarProvider>
    </CrumbProvider>
  );
}

function Where() {
  const path = usePathname();
  const label = useCrumbLabel();
  const nav = activeNav(path);
  const section = path.startsWith("/reglages") ? "Réglages" : nav?.label;
  if (!section) return null;
  return (
    <Breadcrumb className="min-w-0">
      <BreadcrumbList className="flex-nowrap">
        <BreadcrumbItem className={cn("whitespace-nowrap", label && "max-sm:hidden")}>
          {label && nav ? <BreadcrumbLink asChild><Link href={nav.href}>{section}</Link></BreadcrumbLink> : <BreadcrumbPage>{section}</BreadcrumbPage>}
        </BreadcrumbItem>
        {label ? (
          <Fragment>
            <BreadcrumbSeparator className="max-sm:hidden" />
            <BreadcrumbItem className="min-w-0"><BreadcrumbPage className="truncate">{label}</BreadcrumbPage></BreadcrumbItem>
          </Fragment>
        ) : null}
      </BreadcrumbList>
    </Breadcrumb>
  );
}

function Offline() {
  const connected = useConnected();
  if (connected) return null;
  return (
    <div className="px-4 pt-4 sm:px-8">
      <Alert variant="warning">
        <WifiOffIcon />
        <AlertTitle>Connexion interrompue</AlertTitle>
        <AlertDescription>L&apos;application se reconnecte toute seule. Attendez avant de modifier quelque chose.</AlertDescription>
      </Alert>
    </div>
  );
}

function Menu({ me }: { me: { name: string; email: string; role: string; largeText: boolean } }) {
  const path = usePathname();
  const counts = useQuery(api.nav.counts, {});
  const { setOpenMobile } = useSidebar();
  const save = useSave(api.auth.updateMe);
  const active = activeNav(path)?.href;
  // sur un écran bas ou en texte agrandi, la rubrique ouverte reste visible dans le menu
  useEffect(() => {
    const id = requestAnimationFrame(() => void document.querySelector('[data-sidebar="content"] [aria-current="page"]')?.scrollIntoView({ block: "nearest" }));
    return () => cancelAnimationFrame(id);
  }, [active, me.largeText]);
  const signOut = async () => {
    const token = getSession();
    if (token && convexUrl) await new ConvexHttpClient(convexUrl).mutation(api.auth.signOut, { session: token }).catch(() => undefined);
    setSession(null);
  };
  return (
    <Sidebar className="border-none desktop:pt-7">
      <nav aria-label="Menu principal" className="contents">
      <SidebarHeader className="px-5 pt-5 pb-2">
        <Link href="/" onClick={() => setOpenMobile(false)} className="w-fit rounded-md outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring">
          <Image src="/logo.svg" alt="Aïssa Events, accueil" width={1162} height={356} priority className="h-11 w-auto brightness-0 invert sepia-[.35] saturate-[1.6]" />
        </Link>
      </SidebarHeader>
      <SidebarContent className="px-1">
        {navFor(me.role === "admin").map((g, n) => (
          <SidebarGroup key={g.title ?? n} className="py-1.5 [@media(max-height:50rem)]:py-0.5">
            {g.title ? <SidebarGroupLabel className="[@media(max-height:50rem)]:h-7">{g.title}</SidebarGroupLabel> : null}
            <SidebarGroupContent>
              <SidebarMenu className="gap-0.5">
                {g.items.map((i) => {
                  const count = i.count ? counts?.[i.count] : 0;
                  return (
                    <SidebarMenuItem key={i.href}>
                      <SidebarMenuButton asChild isActive={active === i.href}>
                        <Link href={i.href} aria-current={active === i.href ? "page" : undefined} onClick={() => setOpenMobile(false)}>
                          <i.icon />
                          <span>{i.label}</span>
                        </Link>
                      </SidebarMenuButton>
                      {count ? <SidebarMenuBadge className="right-2 bg-sidebar-primary/15 text-sidebar-primary peer-data-active/menu-button:text-sidebar-primary">{count}<span className="sr-only"> à traiter</span></SidebarMenuBadge> : null}
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter className="p-3">
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton size="lg">
                  <Initials name={me.name} className="size-8" />
                  <span className="truncate">{me.name}</span>
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start" className="w-60">
                <DropdownMenuLabel className="truncate">{me.email}</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem onSelect={() => void save.run({ largeText: !me.largeText })}><ALargeSmallIcon />{me.largeText ? "Réduire le texte" : "Agrandir le texte"}</DropdownMenuItem>
                  <DropdownMenuItem asChild><Link href="/reglages" onClick={() => setOpenMobile(false)}><SettingsIcon />Réglages</Link></DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void signOut()}><LogOutIcon />Se déconnecter</DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      </nav>
    </Sidebar>
  );
}
