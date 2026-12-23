"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { PageLoading } from "@/components/dashboard-shell";
import { dashboardPath, useAuth } from "@/context/auth-context";

export default function DashboardRedirect() {
  const { user, loading } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (!loading) router.replace(user ? dashboardPath(user.role) : "/login?next=/dashboard");
  }, [user, loading, router]);
  return <PageLoading />;
}
