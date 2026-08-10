import { PlaceholderPage } from "@/components/placeholder-page";
import { PermissionGate } from "@/components/permission-gate";

export default function SystemPage() {
  return (
    <PermissionGate permission="system.view">
      <PlaceholderPage
        title="System Health"
        phase="A11"
        description="Infrastructure, nightly job, backups, and RPC provider monitoring."
        planned={[
          "API uptime, CPU/RAM/disk, PostgreSQL connections and latency, workers",
          "Backup status: last success, size, last restore test, overdue alerts",
          "RPC providers: primary/fallback BSC status + latency (secrets never exposed)",
        ]}
      />
    </PermissionGate>
  );
}
