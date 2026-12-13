"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { ShieldX } from "lucide-react";
import { useSession } from "@/lib/session";
import { PERMISSION_LABELS, ROLE_LABELS, type Permission } from "@/lib/permissions";
import { Card, CardContent } from "@/components/ui/card";

/** Client-side permission gate. Backend authorization remains authoritative. */
export function PermissionGate({
  permission,
  children,
}: {
  permission: Permission;
  children: React.ReactNode;
}) {
  const { session, can } = useSession();
  const router = useRouter();

  useEffect(() => {
    if (!session) router.replace("/login");
  }, [session, router]);

  if (!session) return null;

  if (!can(permission)) {
    return (
      <div className="flex h-full items-center justify-center p-6">
        <Card className="max-w-md">
          <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
            <ShieldX className="size-8 text-red-400" />
            <div className="font-medium">این صفحه برای نقش شما باز نیست</div>
            <p className="text-sm leading-7 text-muted-foreground">
              نقش شما «{ROLE_LABELS[session.role] ?? session.role}» اجازه‌ی «{PERMISSION_LABELS[permission] ?? permission}» را ندارد.
              اگر فکر می‌کنید لازمش دارید، به مدیر کل بگویید؛ عوض کردن نقش هم ثبت می‌شود.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return <>{children}</>;
}
