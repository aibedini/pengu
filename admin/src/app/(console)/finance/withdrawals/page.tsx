import { PlaceholderPage } from "@/components/placeholder-page";
import { PermissionGate } from "@/components/permission-gate";

export default function WithdrawalsPage() {
  return (
    <PermissionGate permission="withdrawals.view">
      <PlaceholderPage
        title="Withdrawals"
        phase="A8"
        description="Withdrawal review queue with risk context and two-person approval above configurable thresholds."
        planned={[
          "Queue: amount, fee, net, wallet, account age, deposit total, win/loss, risk score",
          "States: REQUESTED → PENDING_REVIEW → APPROVED → BROADCAST → CONFIRMED / REJECTED / CANCELLED",
          "Dual approval: < $25 single Finance approval; ≥ $25 Finance + second approver (configurable)",
          "Admin panel never holds treasury keys — signer is a separate service",
          "Rejection requires a reason code and releases reserved coins",
        ]}
      />
    </PermissionGate>
  );
}
