"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { jdToHtml, type EmailSettings, type RoleEmailSettings } from "@/lib/mail/assessment";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/** Settings → Email content (admins): what the assessment email says for each role. */
export function EmailContent({ initial }: { initial: EmailSettings | null }) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [pending, start] = useTransition();
  const [s, setS] = useState(initial);
  if (!s) return <p className="glass rounded-3xl p-5 text-sm">Run <b>0019_email_types.sql</b> in Supabase → SQL Editor, then reload.</p>;

  const setRole = (role: "ZBM" | "HOS", k: keyof RoleEmailSettings, v: string) =>
    setS({ ...s, roles: { ...s.roles, [role]: { ...s.roles[role], [k]: v } } });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!(s!.passScore > 0 && s!.passScore < 100)) return toast.error("Pass score must be between 1 and 99.");
    if (!(s!.deadlineHours > 0 && s!.deadlineHours <= 720)) return toast.error("Deadline must be between 1 and 720 hours.");
    const { error } = await supabase.from("app_settings").upsert({ key: "email_settings", value: s });
    if (error) return toast.error(error.message);
    toast.success("Email content saved");
    start(() => router.refresh());
  }

  const field = (label: string, value: string | number, onChange: (v: string) => void, type = "text") => (
    <label className="grid gap-1.5 text-sm">
      <span className="font-medium">{label}</span>
      <Input type={type} value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );

  return (
    <form onSubmit={submit} className="glass grid gap-6 rounded-3xl p-4 sm:p-5">
      <p className="text-sm text-muted-foreground">Used by the Round 1 – JD &amp; Assessment email. In the job description, start a line with &quot;- &quot; for a bullet, wrap words in **two stars** for bold, and leave an empty line between paragraphs.</p>
      {(["ZBM", "HOS"] as const).map((role) => (
        <fieldset key={role} className="grid gap-3">
          <legend className="text-base font-semibold">{role}</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            {field("Role title", s.roles[role].title, (v) => setRole(role, "title", v))}
            {field("Assessment link", s.roles[role].testLink, (v) => setRole(role, "testLink", v), "url")}
            {field("Shortlisting code", s.roles[role].code, (v) => setRole(role, "code", v))}
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            <label className="grid gap-1.5 text-sm">
              <span className="font-medium">Extra job description text (optional, the PDF is always attached)</span>
              <textarea rows={10} value={s.roles[role].jd} onChange={(e) => setRole(role, "jd", e.target.value)} className="rounded-xl border border-black/10 bg-white/80 px-3 py-2 text-sm" />
            </label>
            {/* jdToHtml escapes everything typed, so this is safe to insert. */}
            <div className="keep-light overflow-auto rounded-xl border border-black/10 bg-white p-3 text-sm text-[#33433E] [&_ul]:list-disc" dangerouslySetInnerHTML={{ __html: jdToHtml(s.roles[role].jd) || "<p>Preview</p>" }} />
          </div>
        </fieldset>
      ))}
      <div className="grid gap-3 sm:grid-cols-3">
        {field("Pass score (%)", s.passScore, (v) => setS({ ...s, passScore: Number(v) }), "number")}
        {field("Hours to complete", s.deadlineHours, (v) => setS({ ...s, deadlineHours: Number(v) }), "number")}
        {field("Default source", s.defaultSource, (v) => setS({ ...s, defaultSource: v }))}
      </div>
      <Button type="submit" disabled={pending} className="justify-self-start">{pending && <Loader2 className="animate-spin" />} Save email content</Button>
    </form>
  );
}
