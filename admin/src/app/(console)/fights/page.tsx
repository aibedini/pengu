import { PlaceholderPage } from "@/components/placeholder-page";
import { PermissionGate } from "@/components/permission-gate";

export default function FightsPage() {
  return (
    <PermissionGate permission="fights.view">
      <PlaceholderPage
        title="Fight Operations"
        phase="A6"
        description="Tonight's matches, past matches, fight explorer, server-side replay and result explanations."
        planned={[
          "Fight explorer: search by fight ID, player, date, config version, risk state",
          "Fight detail: ratings, loadouts, locked stakes, replay events, settlement",
          "Explain-result view for support and disputes (server-generated only)",
          "Night controls: pause before matchmaking / resume / idempotent retry",
          "Emergency stop: PAUSE_NEW_FIGHTS with reason + audit",
          "Explicitly NOT included: change-winner, arbitrary settlement edits",
        ]}
      />
    </PermissionGate>
  );
}
