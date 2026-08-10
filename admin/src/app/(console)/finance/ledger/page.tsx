import { PlaceholderPage } from "@/components/placeholder-page";
import { PermissionGate } from "@/components/permission-gate";

export default function LedgerPage() {
  return (
    <PermissionGate permission="ledger.view">
      <PlaceholderPage
        title="Ledger"
        phase="A7"
        description="Double-entry ledger explorer. Balances derive from the ledger — there is no edit-balance action."
        planned={[
          "Search by transaction, user, fight, deposit, withdrawal, amount, date",
          "Debit/credit accounts, reason, reference, idempotency key",
          "Corrections only via compensating adjustment transactions (Finance role, audit, dual approval for large amounts)",
          "Assets/liabilities reconciliation must always balance",
        ]}
      />
    </PermissionGate>
  );
}
