"use client";

import type { ReactNode } from "react";
import { PlugZapIcon } from "lucide-react";
import { EmptyState } from "@/components/kit";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useIsMobile } from "@/hooks/use-mobile";
import { HubProvider, convexUrl } from "@/lib/auth-client";

/** Au téléphone, les messages se posent en haut, sur le bandeau : en bas, ils couvriraient les boutons des panneaux. */
function Messages() {
  const mobile = useIsMobile();
  return <Toaster position={mobile ? "top-center" : "bottom-left"} offset={16} closeButton mobileOffset={{ top: 8, left: 16, right: 16 }} />;
}

export function Providers({ children }: { children: ReactNode }) {
  if (!convexUrl) return <EmptyState icon={PlugZapIcon} title="Le hub n'est pas encore relié à vos données" text="Une étape de l'installation manque. Montrez cette page à la personne qui a installé le hub : le guide d'installation explique la suite." />;
  return (
    <HubProvider url={convexUrl}>
      <TooltipProvider delayDuration={300}>{children}</TooltipProvider>
      <Messages />
    </HubProvider>
  );
}
