import { PlaceholderPage } from "@/components/placeholder-page";
import { PermissionGate } from "@/components/permission-gate";

export default function ConfigurationPage() {
  return (
    <PermissionGate permission="config.view">
      <PlaceholderPage
        title="Configuration & Feature Flags"
        phase="A12"
        description="Versioned game configuration and feature flags. Financial config changes require strong permissions."
        planned={[
          "Config: MAX_ACTIVE_PLAYERS, stake/settlement values, fight times, daily prep cap",
          "Versioning: DRAFT → PUBLISHED → SUPERSEDED with creator, reviewer, published_at",
          "Fights pin the exact config version used",
          "Flags: deposits, withdrawals, daily fights, marketplace, referrals, waitlist-only mode",
        ]}
      />
    </PermissionGate>
  );
}
