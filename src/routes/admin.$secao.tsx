import { createFileRoute } from "@tanstack/react-router";
import { SectionError } from "@/components/portal/SectionError";
import { PortalSectionView } from "@/components/portal/portals";

export const Route = createFileRoute("/admin/$secao")({
  errorComponent: SectionError,
  component: Section,
});

function Section() {
  const { secao } = Route.useParams();
  return <PortalSectionView portal="admin" slug={secao} />;
}
