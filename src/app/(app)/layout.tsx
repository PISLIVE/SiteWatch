import { AppShell } from "@/components/app/app-shell";
import { requireUser } from "@/lib/db/session";
import { ensureProfile } from "@/lib/db/queries/profile";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireUser();
  await ensureProfile(user.id);

  return (
    <AppShell name={user.name} email={user.email}>
      {children}
    </AppShell>
  );
}
