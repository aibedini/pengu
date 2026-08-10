import { PlaceholderPage } from "@/components/placeholder-page";
import { PermissionGate } from "@/components/permission-gate";

export default function TasksPage() {
  return (
    <PermissionGate permission="tasks.view">
      <PlaceholderPage
        title="Daily Tasks & Missions"
        phase="A5"
        description="Mission manager with safe-range validation for prep points and combat impact caps."
        planned={[
          "Mission editor: trigger, target, reward, schedule, max completions",
          "Prep-point protection: MAX_DAILY_PREP and combat boost cap enforced client + backend",
          "Daily metrics: completion rate, reward issuance, farming detection",
        ]}
      />
    </PermissionGate>
  );
}
