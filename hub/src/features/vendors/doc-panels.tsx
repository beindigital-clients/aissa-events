"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Doc, Id } from "@convex/_generated/dataModel";
import type { FileView } from "@convex/files";
import { DayInput, Panel, Pick, Rows } from "@/components/kit";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { useSave } from "@/lib/save";
import { VENDOR_DOC } from "@shared/labels";
import { FileField, FormPanel, useFile } from "@/features/catalog/pieces";
import { MessagePanel } from "@/features/orders/message-form";

export type DocKind = Doc<"vendorDocs">["kind"];

export function DocForm({ open, onClose, vendorId, doc, kind: first }: { open: boolean; onClose: () => void; vendorId: Id<"vendors">; doc?: Doc<"vendorDocs"> & { file: FileView | null }; kind?: DocKind }) {
  const save = useSave(api.vendors.saveDoc);
  const file = useFile();
  const [picked, setPicked] = useState<File | null>(null);
  const [kind, setKind] = useState<DocKind>(doc?.kind ?? first ?? "assurance");
  const [label, setLabel] = useState(doc?.label ?? "");
  const [expiresOn, setExpires] = useState(doc?.expiresOn ?? "");
  const [tried, setTried] = useState(false);
  const noFile = !doc && !picked;
  const noLabel = kind === "autre" && !label.trim();
  const submit = async () => {
    setTried(true);
    if (noFile || noLabel) return;
    const upload = picked ? await file.upload(picked) : undefined;
    if (upload === null) return;
    const ok = await save.run({ id: doc?._id, vendorId, kind, label, expiresOn: expiresOn || undefined, upload }, "Document enregistré.");
    if (ok !== undefined) onClose();
  };
  return (
    <FormPanel open={open} onClose={onClose} onSubmit={() => void submit()} title={doc ? "Mettre à jour le document" : "Ajouter un document"} submit="Enregistrer" pending={save.pending || file.pending}>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="d-kind">Document</FieldLabel>
          <Pick id="d-kind" value={kind} onChange={setKind} options={Object.entries(VENDOR_DOC).map(([value, l]) => ({ value: value as DocKind, label: l }))} />
        </Field>
        {kind === "autre" ? (
          <Field data-invalid={(tried && noLabel) || undefined}>
            <FieldLabel htmlFor="d-label">Nom du document</FieldLabel>
            <Input id="d-label" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={120} aria-invalid={tried && noLabel} />
            <FieldError>{tried && noLabel ? "Donnez un nom à ce document." : null}</FieldError>
          </Field>
        ) : null}
        <div className="flex flex-col gap-2">
          <FileField label="Fichier" file={picked} current={doc?.file} onFile={setPicked} />
          <FieldError>{tried && noFile ? "Choisissez le fichier à garder." : null}</FieldError>
        </div>
        <Field>
          <FieldLabel htmlFor="d-exp">Valable jusqu&apos;au</FieldLabel>
          <DayInput id="d-exp" day={expiresOn} onDay={setExpires} />
          <FieldDescription>Le hub vous prévient trente jours avant. Laissez vide s&apos;il n&apos;a pas de date de fin.</FieldDescription>
        </Field>
      </FieldGroup>
    </FormPanel>
  );
}

export function AskDocPanel({ open, onClose, vendor, kind }: { open: boolean; onClose: () => void; vendor: Doc<"vendors">; kind: DocKind }) {
  const draft = useQuery(api.vendors.docDraft, { id: vendor._id, kind });
  const ask = useSave(api.vendors.askDoc);
  const title = "Demander un document";
  if (!draft) return <Panel open={open} onClose={onClose} title={title}><Rows className="p-0" /></Panel>;
  return (
    <MessagePanel
      open={open} onClose={onClose} draft={draft} name={vendor.name} phone={vendor.phone} title={title} sent="Marquer comme demandé" pending={ask.pending}
      onSend={async (s) => {
        const ok = await ask.run({ id: vendor._id, kind, ...s }, `Demande envoyée à ${vendor.name}.`);
        if (ok !== undefined) onClose();
      }}
    />
  );
}
