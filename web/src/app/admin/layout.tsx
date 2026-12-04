import { AdminShell } from "@/components/admin/AdminShell";
import { AppProvider } from "@/lib/app";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppProvider node={false}>
      <AdminShell>{children}</AdminShell>
    </AppProvider>
  );
}
