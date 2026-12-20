import { useSearchParams } from "react-router"

import { AuditTab } from "@/components/admin/audit-tab"
import { DriversSection } from "@/components/admin/drivers-section"
import { InstanceTab } from "@/components/admin/instance-tab"
import { LegalTab } from "@/components/admin/legal-tab"
import { ModerationTab } from "@/components/admin/moderation-tab"
import { OutboxTab } from "@/components/admin/outbox-tab"
import { ProcessSection } from "@/components/admin/process-section"
import { AdminReportsTab } from "@/components/admin/reports-tab"
import { AdminReviewsTab } from "@/components/admin/reviews-tab"
import { ReviewTab } from "@/components/admin/review-tab"
import { UsersTab } from "@/components/admin/users-tab"
import { PageHeader } from "@/components/common/page-header"
import { ADMIN_TABS, resolvePageTab } from "@/lib/page-navigation"

export function AdminPage() {
  const [params] = useSearchParams()
  const tab = resolvePageTab(ADMIN_TABS, params.get("tab"), {}, "review")

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Administration"
        title="Administration"
        description="Manage accounts, review submissions, handle reports, read the audit log, change drivers and mail, and manage registry settings and legal documents."
      />

      {tab === "users" ? <UsersTab /> : null}
      {tab === "review" ? <ReviewTab /> : null}
      {tab === "reviews" ? <AdminReviewsTab /> : null}
      {tab === "reports" ? <AdminReportsTab /> : null}
      {tab === "moderation" ? <ModerationTab /> : null}
      {tab === "audit" ? <AuditTab /> : null}
      {tab === "drivers" ? (
        <div className="flex w-full flex-col gap-10">
          <DriversSection />
          <ProcessSection />
        </div>
      ) : null}
      {tab === "outbox" ? <OutboxTab /> : null}
      {tab === "instance" ? <InstanceTab /> : null}
      {tab === "legal" ? <LegalTab /> : null}
    </div>
  )
}
