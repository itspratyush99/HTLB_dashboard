import { SessionsCalc } from "@/components/sessions/sessions-calc";

export const metadata = { title: "Sessions" };
export const maxDuration = 60;

/** How many 1:1s each interviewer took between two dates, and who they were. */
export default function SessionsPage() {
  return <SessionsCalc />;
}
