import { PlaceholderPage } from "@/components/placeholder-page";
import { PermissionGate } from "@/components/permission-gate";

export default function DepositsPage() {
  return (
    <PermissionGate permission="deposits.view">
      <PlaceholderPage
        title="Deposits"
        phase="A7"
        description="On-chain deposit pipeline. Blockchain verification is backend-authoritative — no visual confirmation."
        planned={[
          "Statuses: DETECTED → VERIFYING → CONFIRMED → CREDITED / REJECTED",
          "tx hash, sender, recipient, token, network, finality state, credited ledger entry",
          "Suspicious flags: reused tx, wrong sender/token/network, RPC disagreement",
        ]}
      />
    </PermissionGate>
  );
}
