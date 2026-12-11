import { expect, it } from "vitest";
import { welcomeTemplate } from "./server";
import { renderWelcome } from "./welcome";

// Guards the template refactor: the welcome (LOI) email must come out byte for byte as before.
it("renders the LOI email unchanged", async () => {
  const r = renderWelcome(
    welcomeTemplate(),
    { to: "v@example.com", cc: "", fullName: "Vaarun Gandhi", firstName: "", role: "HOS", department: "Sales", joiningDate: "2026-12-05", reportingTime: "10:00", manager: "Pratyush", employeeId: "HTLB-0616", location: "Gurugram", senderName: "Umer Rehman", senderTitle: "Senior HR" },
    "https://htlbsystems.com/email/",
    { nameImage: { src: "https://example.com/name.png", width: 1280, height: 144 } },
  );
  await expect(`${r.subject}\n${r.text}\n${r.html}`).toMatchFileSnapshot("./__snapshots__/loi-email.txt");
});
