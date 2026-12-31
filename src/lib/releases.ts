/**
 * Every update of the HTLB Candidate Tracker is named after a flower, in alphabetical order
 * (the way Android used sweets: Lollipop, KitKat…). Add the next release at the top.
 * After Zinnia the alphabet starts again with Indian flowers. Next names: Champa, Dahlia, Gulmohar…
 */
export interface Release {
  name: string;
  date: string; // YYYY-MM-DD
  highlights: string[];
}

export const RELEASES: Release[] = [
  {
    name: "Bakul",
    date: "2026-12-31",
    highlights: [
      "Mark past 1:1s in bulk: \"Mark them now\" on the 1:1 tab and Sessions tab, with \"Fill from current stage\" to pre-pick the likely result",
      "Live cards per interviewer: today's aligned, taken, no-show, LOI sent… and this month against the 500 target",
      "Daily (9 PM) and weekly (Sunday 9 PM) WhatsApp reports to the admin numbers, set up at the bottom of the Sessions tab",
      "Sessions tab: new \"LOI sent\" column (LOIs sent in the dates, whenever the 1:1 was)",
    ],
  },
  {
    name: "Amaltas",
    date: "2026-12-27",
    highlights: [
      "New left sidebar: just icons, and the names open when you hover over it (no more crowded top bar)",
      "Seasonal look that changes by itself through the year: New Year now, then Sankranti, Republic Day, Holi, Eid, Independence Day, Ganesh Chaturthi, Navratri, Diwali, Christmas… and winter, spring, summer, monsoon and autumn in between",
      "Switch it off or on from your profile menu (\"New Year theme\")",
    ],
  },
  {
    name: "Zinnia",
    date: "2026-12-26",
    highlights: [
      "Sessions tab: how many 1:1s each interviewer took between any two dates: aligned, taken, selected, rejected, no-show, not marked, moved away, LOI",
      "Click any number to see the people and their full 1:1 path (e.g. Parul No-show → Gurleen Selected → LOI)",
      "Every move of a 1:1 is now kept, so a No-show that was rescheduled still counts for the first interviewer",
    ],
  },
  {
    name: "Yarrow",
    date: "2026-12-25",
    highlights: ["Schedule 1:1s for many people at once: select them, pick the interviewer, everyone gets their next free time and the WhatsApp"],
  },
  {
    name: "Xeranthemum",
    date: "2026-12-24",
    highlights: ["Admins can schedule a 1:1 for anyone in any stage, with any interviewer, at a free time they pick"],
  },
  {
    name: "Wisteria",
    date: "2026-12-23",
    highlights: [
      "Starred tab: star the top people for sales with the ☆ in front of their name, or several at once with Star…",
      "Filter by Starred / Not starred on any list",
    ],
  },
  {
    name: "Violet",
    date: "2026-12-22",
    highlights: [
      "1:1s are in-house: each one is a Zoom meeting in the interviewer's own Zoom, with its link in the WhatsApp (no Day.Schedule needed)",
      "Settings → Zoom: a 6-step guide and Attach Zoom for every interviewer (checked with a test meeting; the secret is stored encrypted)",
      "Reschedule and Rebook move the same Zoom meeting: same link, new time",
      "Interviewer logins only see My 1:1s, My candidates and My Zoom",
      "Admins can reschedule a 1:1 to someone else in the team (new meeting in their Zoom)",
      "Switching interviewers on no longer needs a Day.Schedule host id",
    ],
  },
  {
    name: "Ushiki",
    date: "2026-12-22",
    highlights: [
      "1-hour WhatsApp reminder before every 1:1, with the time and the Zoom link (one per session; a moved session gets one for its new time)",
      "Analytics: 1:1 results per interviewer: aligned, taken, no-show, rejected, LOI sent, LOI % and sessions taken again",
    ],
  },
  {
    name: "Tulip",
    date: "2026-12-19",
    highlights: [
      "Reschedule button on every 1:1: pick a free time and the session moves on Day.Schedule and in the tracker at once, with a \"rescheduled\" WhatsApp",
      "Rebook moves the person to their new time: the old no-show no longer sits on the list",
      "Three WhatsApps for 1:1s: first booking, rescheduled and rebooked",
      "Working hours saved in the tracker are written to Day.Schedule too, so both always offer the same times",
      "The 1:1 tab follows Day.Schedule by itself (on opening and every 2 minutes): new, moved and cancelled sessions show without Sync now",
    ],
  },
  {
    name: "Sunflower",
    date: "2026-12-19",
    highlights: [
      "Search finds people in any word order and with small spelling differences (\"Geeta Gundla\" finds \"Gundla Geetha\"), and mobiles with or without +91 or spaces",
      "The test sync also finds people by email, so someone who took the test with another mobile still moves to Test Cleared and gets a 1:1",
      "No more copies: someone who took the other role's test, or whose name looks like someone already here, waits for an admin instead of being added again",
      "New Review tab (admins): settle those cases and delete duplicate records in one place",
      "Test tab: \"Submitted, no 1:1\" lists everyone who submitted but has no 1:1, with the reason",
    ],
  },
  {
    name: "Rose",
    date: "2026-12-16",
    highlights: [
      "Automatic 1:1s: every 2 hours the portal's test sheet is read, and everyone new at 50%+ gets the next free Day.Schedule slot (Parul and Pratyush in turn; admins choose who else gets them)",
      "They move to 1:1 Aligned with that interviewer and get a WhatsApp with the date, time and Zoom link (held until 9 am at night)",
      "New 1:1 Aligned tab: your sessions by day with Join Zoom, and Selected / Rejected / No-show buttons (new stages), plus Rebook for no-shows",
      "Admins: sessions, no-shows, LOI sent and LOI received per interviewer, and sessions per week",
      "Working hours per interviewer; booked sessions that no longer fit are listed and moved in one click (new time by email and WhatsApp)",
    ],
  },
  {
    name: "Parijat",
    date: "2026-12-11",
    highlights: [
      "Naukri upload: new Salary only tab, people turned away only because of salary (not Delhi NCR, not freshers), counted by range",
      "HOS ranges below 10 · 10–15 · 15–20 LPA, ZBM below 3 · 3–4 · 4–5 LPA, each with Add all, plus tick boxes for single people",
    ],
  },
  {
    name: "Orchid",
    date: "2026-12-11",
    highlights: [
      "Test tab: total, submitted (and 80%+), in progress and not started for the ZBM and HOS tests, like the website, with the full list",
      "Test upload: submitted → Test Cleared, in progress → new stage Test In Progress, logged in but 0 answered → new stage Test Not Started",
      "Everyone's latest test score and status are saved on their record",
    ],
  },
  {
    name: "Neelkamal",
    date: "2026-12-11",
    highlights: [
      "Christmas theme: light snow, a Santa hat and lights. Switch it off or on from your profile menu",
      "WhatsApp: after sending, everyone accepted moves one tag on from their own tag (72h → 48h → 24h → Hold), whatever the campaign setting",
      "Shortlisting: HOS minimum 20 LPA; the pick-by-hand salary range is gone",
    ],
  },
  {
    name: "Marigold",
    date: "2026-12-11",
    highlights: [
      "Naukri upload: HOS between 12 and 24 LPA (not Delhi NCR, not freshers) are listed apart, to tick and add by hand, or Select all",
      "ZBM minimum salary is now 5 LPA by default; Delhi NCR stays a no for both roles",
      "Settings → Shortlisting: choose where the pick-by-hand range starts (or switch it off), for HOS and ZBM",
      "WhatsApp: separate ZBM and HOS campaigns, and header images for templates that have one",
    ],
  },
  {
    name: "Lotus",
    date: "2026-12-10",
    highlights: [
      "Send on WhatsApp: select candidates and send your AI Sensy campaign straight from the tracker (no CSV)",
      "Reminder campaigns are linked to tags: after sending, everyone AI Sensy accepted moves on (No tag → 72h → 48h → 24h → Hold)",
      "Delivered, read, replies and failures come back from AI Sensy: new WhatsApp page, on each candidate and in the Activity Log",
      "Settings → WhatsApp: campaign names, template values and a test send to your own number",
    ],
  },
  {
    name: "Kaner",
    date: "2026-12-07",
    highlights: [
      "Naukri upload shortlists automatically: HOS at least 24 LPA, ZBM at least 4 LPA, not from Delhi NCR, no freshers",
      "Only shortlisted people are imported; the preview and Upload History show how many weren't, who, and why",
      "Rules editable in Settings → Shortlisting; switch them off for a file that's already shortlisted",
    ],
  },
  {
    name: "Jasmine",
    date: "2026-12-01",
    highlights: [
      "Dark mode: automatic from sunset to sunrise (or always light / always dark), in your profile menu",
      "Sun times worked out on your device for New Delhi, or your own location if you allow it",
    ],
  },
  {
    name: "Iris",
    date: "2026-12-01",
    highlights: [
      "Import several Naukri files at once, checked together for duplicates",
      "Global search: drop a list (or paste), find people by mobile, email and name, see possible matches, download the AI Sensy CSV",
      "Every update now has a flower name (What's new in your profile menu)",
    ],
  },
  {
    name: "Hibiscus",
    date: "2026-12-01",
    highlights: ["Mail: welcome email with the Letter of Intent PDF, Selected stage, who-can-send permission", "LOI PDF works on the live site"],
  },
  {
    name: "Gardenia",
    date: "2026-11-30",
    highlights: ["All tab (ZBM + HOS together)", "Add candidate by hand", "Upload stage list (e.g. LOI Sent / LOI Received)", "Faster page loads and tab switches"],
  },
  { name: "Freesia", date: "2026-11-27", highlights: ["Interviewer list matches by name, then mobile, then email", "Similar names and same-name checks"] },
  { name: "Edelweiss", date: "2026-11-26", highlights: ["Interviewer-list upload: move people to 1:1 Aligned with an interviewer", "1:1 dates, automatic Rescheduled when the time changes"] },
  { name: "Daffodil", date: "2026-11-20", highlights: ["Test-results upload adds people who aren't in the tracker", "Naukri upload fills in their details later"] },
  { name: "Camellia", date: "2026-11-20", highlights: ["Rescheduled tag for 1:1 interviews", "Log out fixed"] },
  { name: "Begonia", date: "2026-11-19", highlights: ["Shortlisted tags (72h, 48h, 24h, Hold) with quick buttons", "Test-results upload moves people to Test Cleared"] },
  {
    name: "Aster",
    date: "2026-11-14",
    highlights: ["First release: Naukri upload, stages, interviewers, Bulk Sender export, Dashboard, Analytics, Activity Log, Settings", "Interviewer logins, admin delete"],
  },
];

export const CURRENT_RELEASE = RELEASES[0];
