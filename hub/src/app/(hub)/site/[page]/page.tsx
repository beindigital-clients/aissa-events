import { SitePageScreen } from "@/features/site/site-screen";

export default async function Route({ params }: { params: Promise<{ page: string }> }) {
  return <SitePageScreen slug={(await params).page} />;
}
