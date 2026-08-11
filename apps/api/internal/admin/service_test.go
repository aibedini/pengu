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
