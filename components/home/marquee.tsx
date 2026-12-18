import type { HomePageQueryResult } from "@/sanity.types";

type MarqueeData = NonNullable<HomePageQueryResult>["marquee"];

export function Marquee({ data }: { data?: MarqueeData }) {
  if (data?.enabled === false) return null;
  if (!data?.items?.length) return null;

  const items = data.items;
  const loop = [...items, ...items];

  return (
    <div className="relative z-[3] overflow-hidden border-y border-[var(--rule)] bg-cream-soft py-8">
      <div className="flex w-max animate-[marquee_38s_linear_infinite] gap-20 whitespace-nowrap motion-reduce:w-auto motion-reduce:animate-none motion-reduce:flex-wrap motion-reduce:whitespace-normal motion-reduce:px-6 motion-reduce:justify-center motion-reduce:gap-x-12 motion-reduce:gap-y-6">
        {loop.map((item, i) => (
          <span
            key={`${item}-${i}`}
            // La 2e copie ne sert qu'à boucler le défilement : cachée aux lecteurs d'écran
            // (sinon chaque mot est lu deux fois) et masquée quand il n'y a pas de défilement.
            aria-hidden={i >= items.length ? true : undefined}
            className={`flex items-center gap-20 font-serif text-[26px] italic leading-none text-ink motion-reduce:gap-12 sm:text-[28px] ${i >= items.length ? "motion-reduce:hidden" : ""}`}
            style={{ fontWeight: 300 }}
          >
            {item}
            <span aria-hidden className="text-[16px] not-italic text-bordeaux">
              ✦
            </span>
          </span>
        ))}
      </div>

      <style>{`
        @keyframes marquee {
          from { transform: translateX(0); }
          to { transform: translateX(-50%); }
        }
      `}</style>
    </div>
  );
}
