import { Missing } from "@/features/home/missing";

export const metadata = { title: "Page introuvable" };
export default function NotFound() {
  return <main className="grid min-h-svh place-items-center"><Missing /></main>;
}
