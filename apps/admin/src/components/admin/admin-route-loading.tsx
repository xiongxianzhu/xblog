import { Spin } from "antd";
import { useAdminMessages } from "@/lib/use-admin-messages";

export function AdminRouteLoading({ fullPage = false }: { fullPage?: boolean }) {
  const txt = useAdminMessages();
  return (
    <div className={fullPage ? "grid min-h-dvh place-items-center" : "grid place-items-center py-8"}>
      <output className="sr-only">{txt("m0222")}</output>
      <Spin delay={250} aria-hidden />
    </div>
  );
}
