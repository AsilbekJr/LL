import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { currentAdmin, serviceKeyConfigured } from "@/lib/admin/server";
import { uz } from "@/lib/i18n/uz";
import { AdminUsers } from "./admin-users";

export const metadata: Metadata = { title: uz.admin.title, robots: { index: false } };
export const dynamic = "force-dynamic";

/** Admin: create accounts and open / close access. Only for ADMIN_EMAILS; others get a 404. */
export default async function AdminPage() {
  if (!(await currentAdmin())) notFound();
  return (
    <>
      <PageHeader title={uz.admin.title} description={uz.admin.description} />
      {serviceKeyConfigured() ? (
        <AdminUsers />
      ) : (
        <EmptyState icon={AlertTriangle} title={uz.admin.noKeyTitle} description={uz.admin.noKeyBody} />
      )}
    </>
  );
}
