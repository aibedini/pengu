package admin

import (
	"testing"
	"time"

	"pengu/internal/config"
)

func testService(t *testing.T) *Service {
	t.Helper()
	s, err := NewService(config.Config{
		AdminRPID: "localhost", AdminRPOrigins: []string{"http://localhost:3001"},
		AdminSessionTTL: 30 * time.Minute, AdminStepUpTTL: 5 * time.Minute,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestPermissionMatrixDeniesFinancialMutationsOutsideFinance(t *testing.T) {
	s := testService(t)
	if !s.HasPermission(RoleFinanceAdmin, "ledger.adjust") {
		t.Fatal("finance admin must adjust ledger")
	}
	for _, role := range []string{RoleOperationsAdmin, RoleRiskAdmin, RoleContentAdmin, RoleReadOnly} {
		if s.HasPermission(role, "ledger.adjust") {
			t.Fatalf("%s unexpectedly has ledger.adjust", role)
		}
		if s.HasPermission(role, "withdrawals.approve") {
			t.Fatalf("%s unexpectedly has withdrawals.approve", role)
		}
	}
}

func TestPermissionMatrixSuperAdminHasAllSensitivePermissions(t *testing.T) {
	s := testService(t)
	for _, permission := range []string{"admins.manage", "emergency.execute", "config.publish", "ledger.adjust", "fights.emergency_stop"} {
		if !s.HasPermission(RoleSuperAdmin, permission) {
			t.Fatalf("SUPER_ADMIN missing %s", permission)
		}
	}
}

func TestStepUpExpiry(t *testing.T) {
	s := testService(t)
	if s.RequiresStepUp(Session{StepUpAt: time.Now()}) {
		t.Fatal("fresh step-up rejected")
	}
	if !s.RequiresStepUp(Session{StepUpAt: time.Now().Add(-10 * time.Minute)}) {
		t.Fatal("stale step-up accepted")
	}
}

func TestGameRolesStayInTheirLane(t *testing.T) {
	s := testService(t)
	for _, role := range []string{RoleGameMaster, RoleSupport, RoleModerator} {
		for _, p := range []string{"ledger.adjust", "withdrawals.approve", "admins.manage", "config.publish", "emergency.execute"} {
			if s.HasPermission(role, p) {
				t.Fatalf("%s unexpectedly has %s", role, p)
			}
		}
	}
	if !s.HasPermission(RoleGameMaster, "game.manage") || !s.HasPermission(RoleGameMaster, "sanctions.ban") {
		t.Fatal("game master must manage the game and ban")
	}
	if s.HasPermission(RoleModerator, "sanctions.ban") || !s.HasPermission(RoleModerator, "sanctions.mute") || !s.HasPermission(RoleModerator, "moderation.act") {
		t.Fatal("moderator mutes and removes messages but does not ban")
	}
	for _, p := range []string{"game.manage", "sanctions.mute", "moderation.act", "economy.goods"} {
		if s.HasPermission(RoleSupport, p) || s.HasPermission(RoleReadOnly, p) {
			t.Fatalf("support/read-only must not have %s", p)
		}
	}
	for _, role := range AllRoles {
		if _, ok := RolePermissions()[role]; !ok {
			t.Fatalf("role %s has no permissions", role)
		}
	}
	known := map[string]bool{}
	for _, p := range AllPermissions {
		known[p] = true
	}
	for role, perms := range RolePermissions() {
		for _, p := range perms {
			if !known[p] {
				t.Fatalf("%s lists unknown permission %s", role, p)
			}
		}
	}
}
