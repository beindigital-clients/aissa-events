"use client";

import { Page } from "@/components/kit";
import { Failure } from "@/features/home/failure";

export default function HubError({ error, retry }: { error: unknown; retry: () => void }) {
  return <Page><Failure error={error} retry={retry} /></Page>;
}
