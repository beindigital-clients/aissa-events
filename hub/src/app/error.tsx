"use client";

import { Failure } from "@/features/home/failure";

export default function RootError({ error, retry }: { error: unknown; retry: () => void }) {
  return <main className="grid min-h-svh place-items-center"><Failure error={error} retry={retry} /></main>;
}
