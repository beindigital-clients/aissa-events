"use client";

import { PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Choice, Page, PageHeader } from "@/components/kit";
import { useAddress } from "./address";
import { Calendar } from "./calendar";
import { Done } from "./done";
import { EntryPanels } from "./entry-panels";
import { Planning } from "./planning";

const VIEWS = [
  { value: "calendrier", label: "Calendrier" },
  { value: "planning", label: "Planning" },
  { value: "termines", label: "Terminés" },
] as const;
type View = (typeof VIEWS)[number]["value"];

export function EventsScreen() {
  const address = useAddress();
  const view: View = VIEWS.find((v) => v.value === address.get("vue"))?.value ?? "calendrier";
  return (
    <Page>
      <PageHeader
        title="Événements"
        actions={
          <>
            <Choice label="Vue" value={view} onChange={(v) => address.push({ vue: v === "calendrier" ? null : v })} options={[...VIEWS]} />
            <Button onClick={() => address.push({ nouveau: "visite", jour: null })}><PlusIcon data-icon="inline-start" />Nouvelle visite</Button>
          </>
        }
      />
      {view === "calendrier" ? <Calendar /> : view === "planning" ? <Planning /> : <Done />}
      <EntryPanels />
    </Page>
  );
}
