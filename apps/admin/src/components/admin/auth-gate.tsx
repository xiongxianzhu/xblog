import { Navigate, Outlet } from "react-router-dom";
import useSWR from "swr";
import { AdminRouteLoading } from "@/components/admin/admin-route-loading";
import { getMe } from "@/lib/api";
import { usePathname } from "@/lib/navigation";

export function AdminAuthGate() {
  const pathname = usePathname().replace(/\/+$/, "");
  const isLogin = pathname === "/admin";
  const isPublic = isLogin || pathname === "/admin/reset-password";
  const isPasswordChange = pathname === "/admin/require-password-change";
  const { data: user, error } = useSWR("admin-me", getMe, { shouldRetryOnError: false });

  if (user && !error) {
    if (user.must_change_password && !isPasswordChange)
      return <Navigate to="/require-password-change" replace />;
    if (!user.must_change_password && (isLogin || isPasswordChange))
      return <Navigate to="/dashboard" replace />;
  } else if (!isPublic) {
    return error ? <Navigate to="/" replace /> : <AdminRouteLoading fullPage />;
  }

  return <Outlet />;
}
