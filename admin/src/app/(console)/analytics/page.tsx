import { PlaceholderPage } from "@/components/placeholder-page";
import { PermissionGate } from "@/components/permission-gate";

export default function AnalyticsPage() {
  return (
    <PermissionGate permission="analytics.view">
      <PlaceholderPage
        title="Analytics"
        phase="A10"
        description="Product funnels, economy tracking, and game-balance telemetry."
        planned={[
          "Funnels: waitlist → invite → deposit → first fight; D1/D7 retention",
          "Economy: coin supplies, marketplace burn, fight volumes, fee revenue, reconciliation",
          "Game balance: item usage, rating-adjusted performance, counter relationships",
        ]}
      />
    </PermissionGate>
  );
}
