"use client";

import { MailIcon, MessageCircleIcon, PhoneIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { mailHref, telHref, whatsappHref } from "@shared/contact";

/** Joindre quelqu'un tout de suite. Rien ne s'affiche pour une coordonnée absente. */
export function ContactButtons({ name, phone, email, compact }: { name: string; phone?: string; email?: string; compact?: boolean }) {
  const wa = phone ? whatsappHref(phone) : null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {phone ? <Button variant="outline" asChild><a href={telHref(phone)} aria-label={`Appeler ${name}, ${phone}`}><PhoneIcon data-icon="inline-start" /><span className="tnum max-sm:hidden">{phone}</span><span className="sm:hidden">Appeler</span></a></Button> : null}
      {wa && !compact ? <Button variant="outline" asChild><a href={wa} target="_blank" rel="noopener noreferrer" aria-label={`Écrire à ${name} sur WhatsApp`}><MessageCircleIcon data-icon="inline-start" />WhatsApp</a></Button> : null}
      {email && !compact ? <Button variant="outline" asChild><a href={mailHref(email)} aria-label={`Écrire à ${name} par e-mail`}><MailIcon data-icon="inline-start" />E-mail</a></Button> : null}
    </div>
  );
}
