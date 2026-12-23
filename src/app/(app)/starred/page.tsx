import { RolePage } from "@/components/candidates/role-page";

export const metadata = { title: "Starred" };

/** Top people for sales: everyone starred, both roles (interviewer logins: their own candidates). */
export default function StarredPage() {
  return <RolePage role="ALL" starredOnly />;
}
