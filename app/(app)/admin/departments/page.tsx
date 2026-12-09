import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Badge } from "@/components/ui/badge";
import { CompanySettingsForm, DepartmentRowForm, NewDepartmentForm } from "@/components/admin/department-forms";
import { getMembers, getPeople } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";
import { displayName, requireSuperAdmin } from "@/lib/viewer";

export const metadata = { title: "Department settings" };

export default async function DepartmentSettingsPage() {
  const v = await requireSuperAdmin();
  const supabase = await createClient();
  const [people, members, { data: settings }] = await Promise.all([
    getPeople(supabase), getMembers(supabase), supabase.from("app_settings").select("*").maybeSingle(),
  ]);
  const active = people.list.filter((p) => p.active);
  return (
    <>
      <PageHeader title="Department settings" description="Add or rename departments and choose each department's head." />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          {v.departments.map((d) => {
            const headId = members.find((m) => m.department_id === d.id && m.is_head)?.user_id ?? null;
            const inDept = members.filter((m) => m.department_id === d.id).map((m) => m.user_id);
            // Anyone can be made head; members of the department are listed first.
            const options = [...active].sort((a, b) => Number(inDept.includes(b.id)) - Number(inDept.includes(a.id)))
              .map((p) => ({ id: p.id, name: displayName(p) + (inDept.includes(p.id) ? "" : " (other department)") }));
            return (
              <Card key={d.id}>
                <CardHeader title={d.name} description={`${inDept.length} ${inDept.length === 1 ? "person" : "people"}`}
                  action={<div className="flex gap-1.5">{d.uses_projects && <Badge tone="accent">Projects</Badge>}{d.kind === "business_relations" && <Badge tone="violet">BR workspace</Badge>}</div>} />
                <CardBody><DepartmentRowForm dept={d} people={options} headId={headId} /></CardBody>
              </Card>
            );
          })}
        </div>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Add a department" />
            <CardBody><NewDepartmentForm /></CardBody>
          </Card>
          <Card>
            <CardHeader title="Company" />
            <CardBody><CompanySettingsForm name={settings?.company_name ?? "Snazzl."} domain={settings?.company_domain ?? null} /></CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
