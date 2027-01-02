"use client";

import type { ReactNode } from "react";
import { PlugZapIcon } from "lucide-react";
import { EmptyState } from "@/components/kit";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { HubProvider, convexUrl } from "@/lib/auth-client";

export function Providers({ children }: { children: ReactNode }) {
  if (!convexUrl) return <EmptyState icon={PlugZapIcon} title="Le hub n'est pas encore branché" text="L'adresse de la base de données (NEXT_PUBLIC_CONVEX_URL) manque. Suivez docs/installation.md, ou lancez « pnpm essai » pour un essai sur cet ordinateur." />;
  return (
    <HubProvider url={convexUrl}>
      <TooltipProvider delayDuration={300}>{children}</TooltipProvider>
      <Toaster position="bottom-center" closeButton mobileOffset={{ bottom: 84, left: 16, right: 16 }} />
    </HubProvider>
  );
}
