import { PlaceholderPage } from "@/components/placeholder-page";
import { PermissionGate } from "@/components/permission-gate";

export default function AdminsPage() {
  return (
    <PermissionGate permission="admins.manage">
      <PlaceholderPage
        title="Admin Accounts"
        phase="A0/A13"
        description="Admin account and role management. Super Admin only; every change requires step-up authentication."
        planned={[
          "Provision admin accounts with passkey enrollment (no shared passwords, ever)",
          "Role assignment and changes with dual approval for escalation",
          "Session revocation: log out all admin sessions",
          "Emergency controls: pause deposits / withdrawals / marketplace / fights, waitlist-only mode",
        ]}
      />
    </PermissionGate>
  );
}
