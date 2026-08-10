import { PlaceholderPage } from "@/components/placeholder-page";
import { PermissionGate } from "@/components/permission-gate";

export default function RiskPage() {
  return (
    <PermissionGate permission="risk.view">
      <PlaceholderPage
        title="Risk & Fraud Center"
        phase="A9"
        description="Risk scores with transparent reason codes, relationship mapping, and graduated enforcement actions."
        planned={[
          "Per-user risk score 0–100 with reason codes (never a bare number)",
          "Signals: multi-account, deposit→withdraw patterns, collusion, referral rings",
          "Relationship graph across wallets, infrastructure, referrals, repeated opponents",
          "Actions: OBSERVE / RESTRICT_WITHDRAWAL / MANUAL_REVIEW / SUSPEND",
          "Weak automated signals can never confiscate balances",
        ]}
      />
    </PermissionGate>
  );
}
