"use client";

import Link from "next/link";
import { SearchXIcon } from "lucide-react";
import { EmptyState } from "@/components/kit";
import { Button } from "@/components/ui/button";

export const Missing = () => <EmptyState icon={SearchXIcon} title="Cette page n'existe pas" text="L'adresse est incomplète, ou la page a changé de place." action={<Button asChild><Link href="/">Revenir à l&apos;accueil</Link></Button>} />;
