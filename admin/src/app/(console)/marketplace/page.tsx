import { PlaceholderPage } from "@/components/placeholder-page";
import { PermissionGate } from "@/components/permission-gate";

export default function MarketplacePage() {
  return (
    <PermissionGate permission="marketplace.view">
      <PlaceholderPage
        title="Marketplace & Content"
        phase="A4"
        description="Item catalog management and marketplace rotations with versioning and publishing workflow."
        planned={[
          "Item catalog: stats modifiers, price, currency, season, enabled flag",
          "Versioning rule: historical items (e.g. IRON_VEST_V1) stay reconstructable forever",
          "Rotations: draft → preview → schedule → publish; settled purchases immutable",
          "Content states: DRAFT / REVIEW / SCHEDULED / ACTIVE / ARCHIVED with creator + reviewer",
        ]}
      />
    </PermissionGate>
  );
}
