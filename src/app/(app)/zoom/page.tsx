import { PageHeader } from "@/components/page-header";
import { ZoomSetup } from "@/components/zoom/zoom-setup";

export const metadata = { title: "My Zoom" };
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** Everyone linked to an interviewer attaches their own Zoom here (admins see everyone). */
export default function ZoomPage() {
  return (
    <>
      <PageHeader title="My Zoom" description="Attach your Zoom once: your 1:1s are then made as meetings in your own Zoom account, with your link." />
      <ZoomSetup />
    </>
  );
}
