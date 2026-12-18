import { safeJsonLd } from "@/lib/seo/json-ld";

/** Balise `<script type="application/ld+json">` à partir d'un objet schema.org. */
export function JsonLd({ data }: { data: unknown }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: safeJsonLd(data) }}
    />
  );
}
