"use client";

import { useState } from "react";
import { MoneyInput, QtyInput } from "@/components/kit";
import { FormPanel } from "./pieces";

/** Remplir une même information sur plusieurs fiches, en une fois. Les lignes laissées vides restent à renseigner. */
export function FillPanel({ open, onClose, title, description, rows, kind, pending, onSave }: { open: boolean; onClose: () => void; title: string; description: string; rows: { id: string; name: string; detail: string }[]; kind: "money" | "qty"; pending: boolean; onSave: (values: { id: string; value: number }[]) => void }) {
  const [values, setValues] = useState<Record<string, number | undefined>>({});
  const filled = Object.entries(values).flatMap(([id, value]) => (value === undefined ? [] : [{ id, value }]));
  return (
    <FormPanel open={open} onClose={onClose} onSubmit={() => (filled.length ? onSave(filled) : onClose())} title={title} description={description} submit="Enregistrer" pending={pending}>
      <ul className="divide-y">
        {rows.map((r) => {
          const props = { id: `v-${r.id}`, className: "w-32 shrink-0", placeholder: "À renseigner" };
          const set = (v: number | undefined) => setValues((x) => ({ ...x, [r.id]: v }));
          return (
            <li key={r.id} className="flex items-center gap-3 py-2.5 first:pt-0">
              <label htmlFor={props.id} className="flex min-w-0 flex-1 flex-col">
                <span className="font-medium">{r.name}</span>
                <span className="text-xs text-muted-foreground">{r.detail}</span>
              </label>
              {kind === "money" ? <MoneyInput {...props} cents={values[r.id]} onCents={set} /> : <QtyInput {...props} qty={values[r.id]} onQty={set} />}
            </li>
          );
        })}
      </ul>
    </FormPanel>
  );
}
