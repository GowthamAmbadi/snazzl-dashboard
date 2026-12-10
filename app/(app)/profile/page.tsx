import { LinkButton } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { ProfileForm } from "@/components/profile/profile-form";
import { ownProfileForm } from "@/lib/profile-data";
import { requireViewer } from "@/lib/viewer";
import { PushSettings } from "@/components/push/push-settings";
import { env } from "@/lib/env";

export const metadata = { title: "My profile" };

export default async function MyProfilePage() {
  const v = await requireViewer();
  const { values, dobMin, dobMax } = await ownProfileForm(v);
  return (
    <>
      <PageHeader title="My profile" description="Your photo, name, title and phone are visible to everyone at Snazzl."
        actions={<LinkButton href={`/profile/${v.id}`} variant="secondary">See how others see it</LinkButton>} />
      <div className="max-w-3xl space-y-[18px]">
        <PushSettings vapidPublicKey={env.vapidPublicKey} />
        <Card><CardBody className="pt-6"><ProfileForm values={values} dobMin={dobMin} dobMax={dobMax} /></CardBody></Card>
      </div>
    </>
  );
}
