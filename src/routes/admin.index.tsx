import { createFileRoute } from "@tanstack/react-router";
import { SectionError } from "@/components/portal/SectionError";
import { PortalOverview } from "@/components/portal/portals";

export const Route = createFileRoute("/admin/")({
  errorComponent: SectionError,
  component: () => <PortalOverview portal="admin" />,
});
