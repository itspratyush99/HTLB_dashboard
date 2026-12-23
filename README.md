<p align="center"><img src="public/brand/htlb-logo.png" alt="HTLB Systems" width="140"></p>

# HTLB Candidate Tracker

The internal recruitment panel of **HTLB Systems** for hiring **Zonal Business Managers (ZBM)** and **Heads of States (HOS)** from Naukri.

**Live:** https://htlb-dashboard.vercel.app

**What the team does with it:**
- Upload the daily Naukri export. Duplicates are caught automatically.
- Track every candidate through the hiring stages.
- Filter on any column, and export straight into the bulk message sender's format.
- Move candidates to their next stage in bulk, with interviewers assigned at 1:1 Aligned.
- See a full history of every candidate and every action.
- Watch progress and bottlenecks on the Dashboard and in Analytics.

**Built with free tools:** Next.js, Supabase (database and login) and Vercel (hosting). It works on laptops and phones.

---

## Contents
1. [First-time setup](#1-first-time-setup-about-30-minutes-no-coding)
2. [Going live on Vercel](#2-going-live-on-vercel)
3. [Updating the live site](#3-updating-the-live-site)
4. [Environment variables](#4-environment-variables)
5. [Team users: adding, removing, passwords](#5-team-users)
6. [The daily routine](#6-the-daily-routine)
7. [Rules reference](#7-rules-reference)
8. [Using it on a phone](#8-using-it-on-a-phone)
9. [Supabase free tier: pausing](#9-supabase-free-tier-pausing)
10. [How the data is protected](#10-how-the-data-is-protected)
11. [Troubleshooting](#11-troubleshooting)
12. [For developers](#12-for-developers)

---

## 1. First-time setup (about 30 minutes, no coding)

### 1.1 Create the Supabase project
1. Go to **https://supabase.com** and sign up (or log in with GitHub or Google).
2. Click **New project**.
   - **Name:** `htlb-candidate-tracker`
   - **Database password:** click *Generate*, then save it in your password manager.
   - **Region:** **South Asia (Mumbai)**.
3. Click **Create new project** and wait 1–2 minutes.

### 1.2 Create the database (22 SQL files, in order)
The files are in `supabase/migrations/`. For **each file, in this order**:
1. Open **SQL Editor → New query**.
2. Open the file in Notepad or TextEdit, select all, copy, and paste it into the editor.
3. Click **Run** and wait for **"Success. No rows returned."**

| # | File | What it adds |
|---|---|---|
| 1 | `0001_init.sql` | Tables, security rules, the 6 stages, interviewers Pratyush / Parul / Umer, role keywords, limits |
| 2 | `0002_uploads.sql` | Upload support and duplicate lookups |
| 3 | `0003_candidate_search.sql` | Table search, filters, sorting, export |
| 4 | `0004_moves_and_history.sql` | Stage moves, interviewers, history, Activity Log |
| 5 | `0005_dashboard_analytics.sql` | Dashboard and Analytics |
| 6 | `0006_settings.sql` | Editable Settings and team-user safety rules |
| 7 | `0007_access_levels_and_delete.sql` | Access levels (Admin / Team member / Interviewer) and admin delete |
| 8 | `0008_shortlist_tags_and_test_results.sql` | Shortlist tags (72h / 48h / 24h / Hold) and the test-results upload |
| 9 | `0009_rescheduled_tag.sql` | "Rescheduled" tag for 1:1 interviews |
| 10 | `0010_add_from_test_file.sql` | Add people from the test file who aren't in the tracker |
| 11 | `0011_interviewer_list_upload.sql` | Interviewer-list upload and 1:1 dates |
| 12 | `0012_interviewer_list_name_match.sql` | Interviewer list: match by name, mobile or email |
| 13 | `0013_all_tab.sql` | The **All** tab (ZBM + HOS together) |
| 14 | `0014_add_candidate_manually.sql` | **Add candidate** by hand |
| 15 | `0015_stage_list_upload.sql` | **Upload stage list** (e.g. LOI Received) |
| 16 | `0016_mail.sql` | **Mail** page: the Selected stage, "can send email" permission, drafts and the email log |
| 17 | `0017_whatsapp.sql` | WhatsApp sends through AI Sensy, delivered / read / replies |
| 18 | `0018_test_progress.sql` | Test Not Started / Test In Progress stages, test results on candidates (Test tab) |
| 19 | `0019_email_types.sql` | Assessment email (HR account) next to the welcome email; Settings → Email content (admins) |
| 20 | `0020_one_one.sql` | Automatic 1:1s: sessions, the **1:1 Aligned** tab, stages Selected / Rejected / No-show, numbers per interviewer |
| 21 | `0021_test_snapshot.sql` | The **Test** tab follows the portal's sheet (refreshed every 2 hours) |
| 22 | `0022_find_people.sql` | Better search, finding test-takers by email too, and the **Review** tab |
| 23 | `0023_reschedule.sql` | **Reschedule** button and the three kinds of 1:1 WhatsApp (aligned · rescheduled · rebooked) |
| 24 | `0024_reminders.sql` | The 1-hour WhatsApp reminder before each 1:1 |
| 25 | `0025_zoom.sql` | In-house 1:1s: each interviewer's Zoom (**Settings → Zoom**), sessions made as Zoom meetings |
| 26 | `0026_starred.sql` | **Starred** tab: star the top people for sales |

> Supabase may warn about **"destructive operations"** on files 2, 4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20 and 21. That's expected: they replace a helper column or function with a newer version. **Run query** is safe, and no candidate data is removed.
>
> Run each file **once**. Running one twice can give "already exists" errors, which are harmless.

> **New Supabase projects only:** projects created recently don't open tables to logged-in users by default, so after logging in you'd see "Your access is switched off" (the server log says *permission denied for table profiles*). After the 16 files, run this once:
> ```sql
> grant usage on schema public to authenticated;
> grant select, insert, update, delete on all tables in schema public to authenticated;
> grant usage, select on all sequences in schema public to authenticated;
> alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
> alter default privileges in schema public grant usage, select on sequences to authenticated;
> revoke delete on public.candidates, public.uploads, public.activity_log from authenticated;
> revoke update on public.activity_log from authenticated;
> revoke update, delete on public.candidate_emails from authenticated;
> ```
> Row Level Security still decides what each person can see and do.

### 1.3 Make it invite-only
Go to **Authentication → Sign In / Providers**, turn **OFF** "Allow new users to sign up", and click **Save**.

### 1.4 Add yourself (you become admin)
1. Go to **Authentication → Users → Add user → Create new user**.
2. Enter your email and a strong password, tick **Auto Confirm User**, and click **Create user**.
   **The first user ever added becomes admin automatically.**
3. Set your display name, either later in the app under **Settings → Team users**, or now in **SQL Editor**:
   ```sql
   update profiles set full_name = 'Your Name' where email = 'you@example.com';
   ```

### 1.5 Copy three values
Go to **Project Settings → API** (or *API Keys*) and copy:

| Value | Where it goes | Secret? |
|---|---|---|
| **Project URL** | `NEXT_PUBLIC_SUPABASE_URL` | No |
| **anon / publishable key** | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | No: it can't read anything without a login |
| **service_role / secret key** | `SUPABASE_SERVICE_ROLE_KEY` | **Yes.** Only ever paste it into Vercel. Never share it, put it in a file, or send it in chat. |

---

## 2. Going live on Vercel

### 2.1 Put the code on GitHub (private)
1. On **github.com**, click **+ → New repository**. Name it `htlb-dashboard`, choose **Private**, and click **Create repository**.
2. Click **"uploading an existing file"**. Drag in **everything inside** the project folder, then click **Commit changes**.

**Never upload these:**
- `node_modules`
- `.next`
- `.env.local`
- the sample files in `samples/`, which contain real candidates' data

On a Mac, press **Cmd + Shift + .** in Finder to show hidden files such as `.gitignore`, so they're uploaded too.

### 2.2 Deploy
1. On **vercel.com**, choose **Continue with GitHub**, then **Add New… → Project → Import** your repository.
2. Under **Environment Variables**, add all three values from 1.5 (see [section 4](#4-environment-variables)).
3. Click **Deploy**. After about 2 minutes the panel is live, e.g. `htlb-dashboard.vercel.app`.

### 2.3 Tell Supabase the live address
In Supabase, go to **Authentication → URL Configuration**, set **Site URL** to your Vercel address (e.g. `https://htlb-dashboard.vercel.app`), and click **Save**.

> **Vercel plan:** the free **Hobby** plan is for **non-commercial use only**. An internal company tool counts as business use, so HTLB should move the project to **Vercel Pro** (US$20/month). Nothing in the setup changes when you upgrade.

---

## 3. Updating the live site

Whenever you receive a new version:
1. **SQL first.** If the new version has a new file in `supabase/migrations/`, run **only that new file** in Supabase → SQL Editor.
2. In GitHub, click **Add file → Upload files**. Drag in everything inside the new folder (same exclusions as above), then click **Commit changes**.
3. Vercel redeploys automatically within about 2 minutes. Watch **Deployments** until it says **Ready**.

### Rose: automatic 1:1s and the 1:1 Aligned tab (run 0020)
1. Run **`0020_one_one.sql`** in the SQL Editor. It adds the stages **Selected** (after 1:1 Aligned, if you don't have it), **Rejected** and **No-show** (at the end). Nobody changes stage.
2. Merge the change on GitHub.
3. Run **`0021_test_snapshot.sql`** too: the **Test** tab then shows the sheet's numbers from every sync.
4. Set it up once: see [Automatic 1:1s](#automatic-11s) below. Nothing is booked or sent until you switch it on in **Settings → 1:1**.

### Orchid: test progress and the Test tab (run 0018)
1. Run **`0018_test_progress.sql`** in the SQL Editor. It adds the stages **Test Not Started** and **Test In Progress** right after Shortlisted (the other stages move down two places; nobody changes stage).
2. Merge the change on GitHub.
3. Upload the latest **ZBM** and **HOS** assessment files once each (Upload History → Upload test results, choose *Which test is this?*). The **Test** tab then shows their numbers.

Test upload rules: **Submitted → JD and Assessment Test Cleared** (any score; an optional pass mark is still there), **In Progress with 1+ answered → Test In Progress**, **In Progress with 0 answered → Test Not Started**. Only from Shortlisted / Test Not Started / Test In Progress, and only forward, so uploading a newer cumulative file is safe.

### Lotus: WhatsApp through AI Sensy (run 0017)
1. Run **`0017_whatsapp.sql`** in the SQL Editor. No candidates change.
2. Merge the change on GitHub.
3. Set it up once: see [WhatsApp setup](#whatsapp-setup-ai-sensy) below.

### Adding the Mail page (if you already run 0015)
1. Run **`0016_mail.sql`** in the SQL Editor (click **Run query** if the warning appears). It adds the **Selected** stage just before LOI Sent; no candidates change.
2. Set up sending once: see [Mail setup](#mail-setup) below.
3. Merge the change on GitHub.

### Kaner: automatic shortlisting on Naukri upload (no SQL)
Merge the change on GitHub; nothing to run in Supabase.

Upload the **full** Naukri export: only shortlisted people are imported. The preview shows **Not shortlisted: N** (with ZBM / HOS split) and a tab listing each person with the reason; Upload History keeps the count (new column) and the list, and the Activity Log mentions it.

Default rules (**Settings → Shortlisting**, editable):
- **HOS:** annual salary at least **24 LPA**. **ZBM:** at least **4 LPA**. Below = not shortlisted.
- **Not from Delhi NCR** (current location): Delhi and its localities, Gurugram/Gurgaon, Noida/Greater Noida, Ghaziabad, Faridabad, Manesar, Sonipat, Bahadurgarh… and the other official NCR districts (Haryana: Panipat, Rohtak, Rewari, Jhajjar, Palwal, Nuh, Bhiwani, Charkhi Dadri, Mahendragarh, Jind, Karnal; UP: Meerut, Hapur, Bulandshahr, Baghpat, Muzaffarnagar, Shamli; Rajasthan: Alwar, Bhiwadi, Neemrana, Bharatpur). Edit the list to narrow or widen it.
- **No freshers** (Naukri experience "Fresher" or 0 years 0 months).
- **No salary in the file** → not shortlisted (can be changed to "shortlisted anyway").

Each upload has **Apply to this file** (on by default): untick it for a file that's already shortlisted, and everyone is imported as before. Duplicates are checked only among shortlisted people.

### Jasmine: dark mode that follows the sun (no SQL)
Merge the change on GitHub; nothing to run in Supabase.

- **Auto** (default): dark from sunset to sunrise, light during the day. It switches by itself at sunrise and sunset, also with the tab left open. Sunrise and sunset are worked out on your device (no internet lookup) for **New Delhi**, or for your own location if you click **use my location** (rounded to ~1 km and kept only in that browser).
- **Light** / **Dark**: always that theme. The choice is per browser.
- Where: profile menu (top right) → **Theme**; on a phone: menu → **Theme**.
- Email and LOI previews on the Mail page stay light, as the candidate will see them.
- For developers: colours are CSS variables in `src/app/globals.css` (`:root` = light, `.dark` = dark), and the dark versions of fixed classes (`bg-white/70`, `text-red-700`…) are at the end of that file. Sun maths: `src/lib/theme.ts`.

### Iris: several Naukri files + Global search (no SQL)
Merge the change on GitHub; nothing to run in Supabase.

**Release names.** Every update is named after a flower, A to Z: Aster, Begonia, Camellia, Daffodil, Edelweiss, Freesia, Gardenia, Hibiscus, Iris, Jasmine, **Kaner** (shortlisting); next Lotus, Marigold, Neelkamal… The list is in `src/lib/releases.ts` and in the app under your profile menu → **What's new**. Add the next release at the top of that file.

**Several Naukri files at once.** On **Upload Naukri file**, choose or drop several exports together. They're combined into one preview (the file list shows which rows came from which file), so someone in two files is caught as a duplicate, and they're imported as one Upload History entry ("2 files: …").

**Global search** (menu → **Search**, admins and team members). Drop a CSV / Excel with any of name, mobile or email — or paste lines like `Ravi Kumar, 9876543210`, an email, or a number.
- **Found** (ticked): same mobile, same email, or the same name when only one person in that role has it.
- **Possible** (not ticked, amber): middle name differs ("Prashant Kale" ~ "Prashant Suresh Kale"), similar spelling, same surname with a similar first name, same first name with a similar surname, same email username at another domain, a mobile one digit off, or a name several people share.
- **Not in tracker**: tick them (or **Not in tracker (from list)**) to export them with the name and mobile from your list.
- **Download for AI Sensy** makes the same CSV as the Bulk Sender export (Name, Mobile Number, Source, Tags, booking_at; BOM; one row per mobile), named `Search_<list>_<date>.csv`, and logs it in the Activity Log. Look in ZBM + HOS or one role.

### Adding the stage-list upload (if you already run 0014)
1. Run **`0015_stage_list_upload.sql`** in the SQL Editor. No data changes.
2. If you don't have an **LOI Received** stage yet, add it in **Settings → Hiring stages** (after LOI Sent).
3. Merge the change on GitHub.

**Upload History → Upload stage list (LOI…)**: drop a CSV / Excel of people who reached a stage (e.g. everyone whose LOI was received) and choose the stage. **LOI Received** is picked automatically when it exists (or the stage named in the file name).
- Found by **name**, then mobile, then email — any one column is enough (same matching as the interviewer list). If the name matches someone whose mobile differs and the file's mobile belongs to another person, the mobile wins.
- **Look in:** ZBM + HOS, or one role. A file named like `HTLB-ZBM-…` only looks at ZBM (change it in the preview).
- Earlier stages → moved. Already there → left. **Later stage** (e.g. Webinar Invitation) → left unless you tick *Move these back too*. Similar name / more than one match / not in tracker → listed, not changed.
- Saved in Upload History (*Stage list*) and the Activity Log. Uploading the same file again moves nobody twice.

### Adding candidates by hand (if you already run 0013)
1. Run **`0014_add_candidate_manually.sql`** in the SQL Editor. No data changes.
2. Merge the change on GitHub.

**Add candidate** (All / ZBM / HOS tabs, admins and team members): only the **name** is required (and the role in the All tab). Optional: mobile, email, company, designation, experience, CTC, city, notice period, stage (+ Shortlisted tag, or interviewer and 1:1 time for 1:1 Aligned), and under *More details*: other mobile, preferred locations, home town, gender, degrees, resume headline, profile link, notes.
- Before saving, it checks for someone with the same name, mobile or email in that role and shows them; **Add anyway** if it's a different person.
- Hand-added people show an **Added by hand** badge, and appear in the Activity Log ("Added by hand" filter) and their history.
- If they later come in a Naukri file (same role + mobile), the upload fills in their missing details instead of adding them twice.

### Adding the All tab (if you already run 0012)
1. Run **`0013_all_tab.sql`** in the SQL Editor. It only updates the list functions; no data changes.
2. Merge the change on GitHub (or upload the files). The **All** tab appears first in the menu.

The All tab works exactly like ZBM and HOS (search, filters, Shortlisted tags, Rescheduled, export, bulk moves, delete), with a **Role** column. Exports from it are named `All_…csv`. Interviewer logins see only their own candidates there too.

### Name matching for the interviewer list (if you already run 0011)
1. Run **`0012_interviewer_list_name_match.sql`** in the SQL Editor. It only adds a lookup; nothing changes.
2. Upload the new files to GitHub and click **Commit changes**.

### Adding the interviewer-list upload (if you already run 0010)
1. Run **`0011_interviewer_list_upload.sql`** in the SQL Editor (click **Run query** if the warning appears). No candidates change.
2. Upload the new files to GitHub and click **Commit changes**.

### Adding people from the test file (if you already run 0009)
1. Run **`0010_add_from_test_file.sql`** in the SQL Editor (click **Run query** if the warning appears). No candidates change.
2. Upload the new files to GitHub and click **Commit changes**.

### Adding the Rescheduled tag and the logout fix (if you already run 0008)
1. Run **`0009_rescheduled_tag.sql`** in the SQL Editor (click **Run query** if the warning appears). No candidates change.
2. Upload the new files to GitHub and click **Commit changes**. Vercel redeploys in about 2 minutes.

### Adding shortlist tags and test-results upload (if you already run 0007)
1. Run **`0008_shortlist_tags_and_test_results.sql`** in the SQL Editor. Supabase may show the "destructive operations" warning: click **Run query**. It's safe, and no candidates change. Everyone in Shortlisted starts with **No tag**.
2. Upload the new files to GitHub and click **Commit changes**. Vercel redeploys in about 2 minutes.
3. Check **Settings → Shortlist tags** (72h, 48h, 24h, Hold) and the **Test-results upload** stage below it.

### Adding access levels and delete (if you already run the final version)
1. Run **`0007_access_levels_and_delete.sql`** in the SQL Editor. Everyone keeps full access until an admin changes it.
2. Upload the new files to GitHub and click **Commit changes**.

### Upgrading from Phase 5 to this final version
1. Run **`0006_settings.sql`** in the SQL Editor.
2. In **Vercel → Project → Settings → Environment Variables**, add **`SUPABASE_SERVICE_ROLE_KEY`** (the secret key from 1.5). Tick all environments and click **Save**.
3. Upload the new files to GitHub and click **Commit changes**. This also triggers the redeploy that picks up the new variable.

If you only change an environment variable, redeploy from **Vercel → Deployments → ⋯ → Redeploy**.

---

## 4. Environment variables

| Name | Required | Value | Used for |
|---|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Project URL, e.g. `https://abcd.supabase.co` | Connecting to the database |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | anon / publishable key | Login. Data still needs a logged-in team member. |
| `SUPABASE_SERVICE_ROLE_KEY` | Recommended | service_role / secret key | **Settings → Team users**: adding people and resetting passwords. Used only on the server, and only for admins. |
| `AISENSY_API_KEY` | For WhatsApp | AI Sensy → Developer Hub → **API Campaign Key** | **Secret.** Sending campaigns from **Send on WhatsApp**. See [WhatsApp setup](#whatsapp-setup-ai-sensy). |
| `AISENSY_WEBHOOK_SECRET` | For WhatsApp | Long random text, also typed in AI Sensy's webhook | **Secret.** Proves that delivered / read / reply notifications come from AI Sensy. Also needs `SUPABASE_SERVICE_ROLE_KEY`. |
| `DAYSCHEDULE_API_KEY` | For automatic 1:1s | Day.Schedule → **Settings → API keys** | **Secret.** Booking 1:1s. See [Automatic 1:1s](#automatic-11s). |
| `ONEONE_SYNC_SECRET` | For automatic 1:1s | Long random text (`openssl rand -hex 24`), also saved in the sheet's Apps Script | **Secret.** Proves the 2-hourly sync comes from your Apps Script. Also needs `SUPABASE_SERVICE_ROLE_KEY`. |
| `ONEONE_SHEET_URL` | Optional | The sheet Apps Script's web app URL (ends in `/exec`) | The **Sync now** button on the 1:1 Aligned tab reads the sheet through it. |
| `MAIL_APPS_SCRIPT_URL` | For Mail | Apps Script web app URL (ends in `/exec`) | Sending welcome emails. See [Mail setup](#mail-setup). |
| `MAIL_APPS_SCRIPT_SECRET` | For Mail | Long random text, also saved in the script | **Secret.** Proves to the script that the request comes from this panel. |
| `EMAIL_ASSET_BASE_URL` | Recommended | `https://htlbsystems.com/email/` | Where email apps load the 5 email pictures (hosted on the company website). Defaults to this dashboard's own `/email/` folder on Vercel. |
| `MAIL_FROM_NAME` | Optional | `HTLB Systems` | Sender name shown in the inbox. |
| `MAIL_FROM_ADDRESS` | Optional | e.g. `recruitments@htlbsystems.com` | Send as this address. Must be the script's own account or one of its Gmail "Send mail as" addresses. Empty = the script's account. |
| `MAIL_REPLY_TO` | Optional | `recruitments@htlbsystems.com` | Where replies go. |
| `PUBLIC_APP_URL` | Optional | e.g. `https://panel.htlbsystems.com` | The dashboard's public address, used in the name-picture links in emails. Only needed on a custom domain; on Vercel it's detected automatically. |
| `MAIL_TEST_ADDRESSES` | Optional | e.g. `recruitments@htlbsystems.com,hr@example.com` | Extra choices for **Send test to**. The sender's own login email is always offered; tests can't go anywhere else. |

For running on your own computer, copy `.env.example` to `.env.local` and fill it in. `.env.local` is never uploaded.

### WhatsApp setup (AI Sensy)

**Send on WhatsApp** (on ZBM, HOS and All, after selecting candidates) sends an AI Sensy campaign to each of them directly, so there is no CSV to download and upload. Who can send: admins and full team members (not interviewer logins). Keys never go into chat, email or the code; only into Vercel.

1. **Campaigns in AI Sensy.** For each message (72h, 48h, 24h, final): **Campaigns → + Launch → API Campaign**, pick the approved template, **Set live**. Note each campaign's exact name.
2. **API key.** AI Sensy → **Developer Hub → API Campaign Key**. Regenerate it if you don't have it saved. In Vercel → **Settings → Environment Variables**, add `AISENSY_API_KEY` = that key.
3. **Webhook secret.** Make up a long random text (e.g. 40 letters and numbers). Add it in Vercel as `AISENSY_WEBHOOK_SECRET`.
4. **Redeploy** in Vercel (Deployments → ⋯ → Redeploy) so the new settings take effect.
5. **Webhook in AI Sensy.** Developer Hub → **Project Webhooks → add**:
   - URL: `https://htlb-dashboard.vercel.app/api/aisensy/webhook` (shown with a Copy button in **Settings → WhatsApp**)
   - Shared secret: the same text as `AISENSY_WEBHOOK_SECRET`
   - Topics: `contact.campaign.sent`, `contact.campaign.delivered`, `contact.campaign.read`, `message.status.updated`, `message.sender.user`
6. **In the tracker: Settings → WhatsApp.** For each campaign, type the AI Sensy name, choose the **tag group** it is for (72h reminder → *No tag*, 48h → *72h*, 24h → *48h*, final → *24h*) and what fills each `{{1}}`, `{{2}}`… of the template (first name, full name, role, interviewer, stage or fixed text). Save, then **Send test** to your own number.

**Daily use.** In Shortlisted, click a tag button (e.g. 48h), select all, **Send on WhatsApp**. The linked campaign is picked automatically; after sending, everyone AI Sensy accepted moves to the next tag. Anyone not accepted stays, with the reason, and can be retried. People without a valid mobile are skipped, as in the export.

**Statuses.** The **WhatsApp** page lists every message with **Sent / Delivered / Read / Replied / Failed** and the reply text, with a **Replied** filter. The same shows on each candidate and in the Activity Log. Admins can see the raw notifications in **Settings → WhatsApp → Latest notifications** to check the webhook works. AI Sensy calls its webhooks "beta"; if statuses stop arriving, check there first.

### Automatic 1:1s

Every 2 hours, day and night (no laptop needed), a small Google Apps Script sends the portal's assessment sheet to the tracker. The tracker then:
1. **Updates test results** like the Test upload (Submitted → Test Cleared, In progress / Not started → their stages). People not in the tracker are **added** (never without a valid mobile). Rows marked *Deleted* are ignored.
2. **Books a 1:1** for everyone who **submitted after the cut-off** (Settings → 1:1; first set to 14 Dec 2026, 12:06 am, just after the last person booked by hand) with **50% or more** and an **email**: the next free slot on the role's Day.Schedule event, shared in turn between the interviewers switched on for automatic 1:1s (to start with only **Parul and Pratyush**; Umer and anyone added later get none until an admin switches them on, on the 1:1 Aligned tab or in Settings → 1:1). Day.Schedule emails them the invite immediately. They move to **1:1 Aligned** with that interviewer. Before booking, it checks Day.Schedule for a session already booked for that email and links it instead. People without an email are not booked; they're listed in the sync report on the 1:1 Aligned tab.
3. **Sends the WhatsApp** ("your 1:1 is aligned", with date, time and Zoom link) between 9 am and 9 pm IST. Bookings made at night get it after 9 am. Messages wait (nothing is lost) while the WhatsApp is switched off or the template isn't set; switching it on sends them all in one go.

**Set up once** (keys only ever go into Vercel or the script's properties, never into chat or code):
1. Day.Schedule → **Settings → API keys** → create one. Vercel → Environment Variables: `DAYSCHEDULE_API_KEY`.
2. Make a long random text (`openssl rand -hex 24`). Vercel: `ONEONE_SYNC_SECRET`. Check `SUPABASE_SERVICE_ROLE_KEY` is there too. **Redeploy.**
3. AI Sensy: one **API campaign** per role with your approved "1:1 aligned" template, **Set live**.
4. **The script.** Signed in as a Google account that can open the assessment sheet, go to [script.google.com](https://script.google.com) → **New project**, paste `apps-script/OneOneSync.gs`. **Project Settings → Script properties**: `SHARED_SECRET` = the same text as `ONEONE_SYNC_SECRET`, `TRACKER_URL` = `https://htlb-dashboard.vercel.app` (optional: `SHEET_ID`, `SHEET_NAME`). Choose **installTrigger** and click **Run** (allow the permissions). Then **Deploy → New deployment → Web app**, Execute as **Me**, access **Anyone**, and put the URL in Vercel as `ONEONE_SHEET_URL` (for the Sync now button; redeploy).
5. **Settings → 1:1** (admins): type each role's AI Sensy campaign and what fills each `{{1}}`, `{{2}}`… (first name, date, time, Zoom link…), **Send test** to your number, check the Day.Schedule host id and login of each interviewer, then tick **Book 1:1s automatically** and **Send the WhatsApp** and save.
6. In the script, choose **syncNow** → **Run** once to start straight away (or **Sync now** on the 1:1 Aligned tab).

**Day.Schedule → tracker.** Every sync also brings in the 1:1 sessions on Day.Schedule from 2 days ago to 3 weeks ahead, including ones booked by hand. Each is matched to the candidate by mobile, then email, then (only if unique) name, and gets its interviewer from the host. Cancelled ones are marked cancelled, and Day.Schedule's no-shows become No-show. Upcoming sessions move the person to 1:1 Aligned. For the full history, use **Settings → 1:1 → Day.Schedule history → Import from Day.Schedule** (admins; choose the dates). It never books or sends anything and is safe to run again.

**Working hours (admins, 1:1 Aligned tab).** Set when each interviewer takes 1:1s: weekly hours (Mon–Sun), breaks (every day), and date exceptions (a day off, or other hours on one date). Automatic booking and Rebook only use 10-minute slots inside these hours, never in a break, and only for interviewers switched on. Interviewers with no hours get nothing. To start with: Pratyush Tue–Fri 1:30–5:00 PM, Sat 1:30–2:30 PM and Sun 1:00–3:00 PM; Parul Tue–Sun 12:30–5:00 PM; both with a 3:00–3:40 PM break; nobody on Monday. Upcoming sessions outside the hours show an **Outside hours** label, and a **Sessions outside working hours** box lists them with the time each would move to (it checks by itself after you save new hours). **Move** reschedules them on Day.Schedule (same interviewer and Zoom link; Day.Schedule emails the new time) and sends the 1:1 WhatsApp again with the new date and time. Nobody is moved to a time less than 2 hours away; sessions with an outcome, and sessions of interviewers with no hours set, are left alone. If a session is moved on Day.Schedule after its WhatsApp went out, the sync sends the WhatsApp again with the new date and time.

**1:1 Aligned tab.** Everyone sees *their own* sessions by day: time, name, role, test %, mobile and **Join Zoom**. Interviewer logins only ever see theirs; team members can switch to another interviewer or **Everyone** (the login linked to each interviewer is set in Settings → 1:1). **Selected / Rejected / No-show** move the candidate to that stage with the interviewer's name kept (Undo is next to it). **Rebook** on a no-show takes the next free slot and sends the WhatsApp again. Earlier sessions with no button pressed stay at the top under *Waiting for an outcome*. Admins also get **Numbers**: sessions taken, selected, rejected, no-shows, LOI sent and LOI received per interviewer, and sessions per week. The LOI Sent upload works as before and keeps the interviewer.

### Mail setup

The **Mail** page sends each selected candidate a branded welcome email with their **Letter of Intent** (PDF) attached. Emails are sent for free by a small Google Apps Script running in the Google account they should come from (e.g. `recruitments@htlbsystems.com`).

1. **Make a long random secret** (on your computer): `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Keep it private.
2. **Create the script:** signed in as the sending Google account, open **script.google.com → New project**, name it `HTLB Mailer`, replace the code with **`apps-script/Mailer.gs`** from this repo, and save.
3. **Store the secret:** **Project Settings (⚙) → Script properties → Add**: name `SHARED_SECRET`, value = the secret from step 1.
4. **Allow Gmail:** in the editor choose the function **`authorize`** and click **Run**, then accept the permissions.
5. **Deploy:** **Deploy → New deployment → ⚙ → Web app**. *Execute as:* **Me**. *Who has access:* **Anyone**. Click **Deploy** and copy the **Web app URL** (ends in `/exec`).
6. **In Vercel** (and `.env.local` for testing on your computer) add `MAIL_APPS_SCRIPT_URL` = that URL and `MAIL_APPS_SCRIPT_SECRET` = the secret, then redeploy.
7. **Check:** open **Mail → Check mail service**. It shows which account sends and how many emails are left today.

**Assessment email (HR account):** run `supabase/migrations/0019_email_types.sql`, then repeat steps 1–6 signed in as **hr@htlbsystems.com**, adding `MAIL_HR_APPS_SCRIPT_URL` and `MAIL_HR_APPS_SCRIPT_SECRET`. Each role's job description PDF (`src/lib/mail/assets/jd-ZBM.pdf`, `jd-HOS.pdf`) is attached as is; extra text can be added in **Settings → Email content**. Send from a candidate's panel → **Assessment email**. A normal Gmail account sends about 100 a day. Preview deployments never send unless `EMAIL_DRY_RUN=false`.

**Who can send:** admins always. An admin can allow anyone else in **Settings → Team users → Mail → Can send**. Senders never need the recruitment Gmail's password: the emails go out from the account that runs the script, and the log records which dashboard user sent each one.

**Daily routine:**
1. In All / ZBM / HOS, tick the selected candidates and **Move to stage… → Selected**.
2. Open **Mail**, click a candidate, and fill in the joining details (department, joining date, reporting time, manager, employee ID, location). Name, email and city are already filled in from the tracker and can be changed. Check the **Letter of Intent** figures (CTC, bonus, incentives…).
3. Look at the **Email** and **Letter of Intent** previews, then **Send test to**. Pick your own login email or one of the `MAIL_TEST_ADDRESSES`. It arrives with `[TEST]` in the subject and doesn't count as sent.
4. **Send to candidate.** It can only be sent once; after that the button becomes **Resend**. Then move them on (e.g. to LOI Sent) with the button that appears.
5. Several at once: tick up to 10 candidates on the Mail page whose details show **Ready**, then **Send to selected**. They are sent one after another, each with their own details.

Every send (and every failure, with the reason) is kept in the candidate's email log on their Mail page. Real sends also appear in their history and in the Activity Log ("Emails sent").

**Limits:** a normal Gmail account can send to about 100 people a day, a Google Workspace account about 1,500.

**Dark mode:** the candidate's name under the banner is a picture, because mail apps recolour text in dark mode (Gmail on iPhone turned the white name black) but never recolour pictures.
- The dashboard draws each name picture when the email is opened, at `/mail-name/<signed code>.png`. Nothing is stored anywhere.
- The link is signed with `MAIL_APPS_SCRIPT_SECRET`, so it can't be used to make pictures of other text. Don't change that secret afterwards, or names in already-sent emails stop loading.
- On Vercel the dashboard's public address is detected automatically.

**Testing on a laptop:** mail apps can't reach `localhost`, so give the local dashboard a temporary public address with a free Cloudflare tunnel:
1. With `npm run dev` running, open a second terminal and run `npx cloudflared@0.9.0 tunnel --url http://localhost:3000`.
2. Copy the `https://….trycloudflare.com` address it prints into `.env.local` as `PUBLIC_APP_URL=`. The dev server picks it up by itself.
3. Send your tests. Press **Ctrl+C** in that terminal to close the tunnel. The address changes every time, so update `PUBLIC_APP_URL` each time you start it.

Without a tunnel, sending stops with a message saying so (previews still work).

**Changing things:**
- **Email design:** `src/lib/mail/templates/`: `layout.html` is shared; each email type has its own `*.content.html` and `*.closing.html`. Keep the Gmail fixes in them.
- **Letter wording:** `src/lib/mail/loi.ts`, in `LOI_CONTENT`.
- **Default figures per role:** `LOI_DEFAULTS` in the same file. The **HOS** letter is a first draft based on the ZBM sample, so check it before sending HOS letters.
- **Company phone, links and role titles:** `src/lib/mail/config.ts`.

---

## 5. Team users

### Adding a team member
**From the panel (admins):**
1. Go to **Settings → Team users → Add a team member**.
2. Enter their name and email. A strong password is suggested; tick **Make admin** if needed.
3. Click **Add team member**.
4. Share the email and password **privately**, e.g. a direct WhatsApp message. They can log in straight away.

**From Supabase** (if `SUPABASE_SERVICE_ROLE_KEY` isn't set):
1. Go to **Authentication → Users → Add user → Create new user**.
2. Enter their email and a password, and tick **Auto Confirm User**.
3. Set their name in **Settings → Team users**.

### Access levels
An admin sets each person's access in **Settings → Team users → Access**:

| Access | Sees | Can |
|---|---|---|
| **Admin** | Everything | Everything a team member can, plus add people, change access, reset passwords, and **delete candidates** |
| **Team member** | All candidates | Upload, filter, export, move stages, assign interviewers, edit Settings (except Team users) |
| **Interviewer** | **Only candidates tagged with their interviewer name** (e.g. Parul) in ZBM / HOS, Dashboard, Analytics and Activity Log | Filter, export and move the stage of their own candidates. They can't upload, open Settings or Upload History, reassign interviewers, or delete |

**Setting someone up as an interviewer:**
1. Make sure their name exists in **Settings → Interviewers**.
2. Choose **Interviewer: own candidates only**. The matching interviewer is picked automatically ("Parul Sharma" → Parul); change it if needed.

**Rules for interviewer access:**
- **Who interviews whom** is decided by admins and team members when they move candidates to 1:1 Aligned, or with **Interviewer…**.
- **A candidate reassigned to someone else** disappears from the first interviewer's view.
- **These limits are enforced by the database itself**, so an interviewer can't get around them.

**Making someone an admin:**
- Choose **Admin** in their Access dropdown.
- Nobody can remove their own admin access, and there is always at least one active admin.

Each person can change their own display name.

**Removing someone without losing their history:**
- In **Settings → Team users**, click **Switch off**. They're locked out immediately, and everything they did stays in the history.
- **Switch on** brings them back.

**Forgotten password:**
- In **Settings → Team users**, click the 🔑 key icon and choose **Set password**, then share the new password privately.

### Deleting candidates (admins only)
1. **Select the candidates.** In ZBM / HOS, select them, or open one candidate's panel.
2. **Click Delete….** You'll see the list of people being deleted.
3. **If the candidate asked for their data to be removed**, tick **Also remove their names from the Activity Log**.
4. **Type the number** of candidates, then click **Delete permanently**.

**What happens:**
- Their details are removed for everyone, **permanently**. The free Supabase plan has no backups, so export them first if you might need them.
- The Activity Log records who deleted how many (and their names, unless you ticked the box).
- Their earlier history lines stay, unlinked.

---

## 6. The daily routine

Same steps for **ZBM** and **HOS**. Only Admins and Team members can do this, not Interviewer logins.

1. **Test results first:** in **Upload History → Upload test results**, drop the assessment CSV or Excel.
   - The preview shows who will move to *JD and Assessment Test Cleared*, who already moved, and who isn't in the tracker.
   - Click **Move N**. These people stop getting reminders.
2. **24h → Hold:** in **ZBM**, click the **24h** chip, then **Select all N**, then **Export for Bulk Sender → Download CSV**.
   - Send the final message from the bulk sender.
   - Back in the panel, click **Move these N from 24h to Hold**.
3. **48h → 24h:** the same with the **48h** chip.
4. **72h → 48h:** the same with the **72h** chip.
5. **Naukri upload:** in **Upload History → Upload Naukri file**, drop today's export and click **Import**. New candidates arrive in Shortlisted with **No tag**.
6. **No tag → 72h:** the same with the **No tag** chip.
7. Repeat for **HOS**, then check the **Dashboard**.

The chips show live counts, and clicking one clears any earlier selection, so groups never mix. Upload the CSV to the bulk sender **without opening it in Excel**.

For other stages: open **Filters**, tick the stage, **Select all**, **Export**, then **Move these … exported candidates to stage…** (for 1:1 Aligned, pick the interviewer).

---

## 7. Rules reference

### 7.1 Uploads and duplicates

1. Download the export from Naukri and drop it on the upload page. It's read **in your browser**, and nothing is saved until you click Import.
2. **Role** is detected from Job Title using the keyword rules in Settings, ignoring letter case. "ZBM" and "HOS" only count as whole words, so "Hospital" isn't HOS. If no keyword matches, or both roles match, the row goes to the **Unassigned** tab, where you choose ZBM, HOS or Skip.
3. **Duplicates** are checked within each role, after trimming spaces and ignoring letter case:
   - **Exact** (name + mobile + email all match): skipped. The existing candidate's stage and history stay as they are.
   - **Possible** (mobile *or* email matches, but something differs): you choose **Skip** (the default) or **Add as new** for each row.
   - The same person listed twice in one file is caught too.
4. **Cleaning rules:**
   - "NA" becomes empty.
   - Dates are converted from DD-MMM-YYYY.
   - The first valid 10-digit mobile is the main number. Anything else in the cell is stored as an alternate number.
   - The first email is the main email. Any other email in the cell is stored as an alternate (Naukri sometimes lists two).
   - Experience is converted to months.
   - Salary is converted to INR lakhs, whatever currency is written.
   - The hidden link behind "View profile" is saved.
   - Screening answers (Ans(...) columns) are saved per question.
   - The full original row is kept as well.
5. **Rows that can't be imported** (no name, or neither a valid mobile nor an email) appear in **Errors**. Imported rows with a problem, such as a phone number damaged by Excel, appear in **Warnings**.
6. New candidates always start in **Shortlisted**. An upload never changes or deletes an existing candidate.

If the internet drops during an import, the upload shows **"Stopped part-way"** in Upload History. Upload the same file again: the candidates already saved are skipped as exact duplicates, and only the missing ones are added.

### 7.2 Bulk-sender export

- **Columns, in this order:** `Name,Mobile Number,Source,Tags,booking_at`
- **Name:** trimmed, and quoted only if it contains a comma.
- **Mobile Number:** `91` plus the 10-digit mobile, digits only, e.g. `919962791460`.
- **Source:** always `ORGANIC`. **booking_at:** always empty.
- **Tags:** empty, or the candidate's stage, interviewer, or custom text, chosen in the dialog.
- **File format:** UTF-8 with BOM, LF line endings, one newline after the last row.
- **Skipped:** candidates without a valid mobile, and a second candidate with the same mobile. Both are listed after the download.
- **File name:** `ROLE_Stage_DD-MMM-YYYY.csv`. "1:1 Aligned" becomes `1-1-Aligned`, and exports covering several stages are called `Mixed`.
- **Every export is recorded** in the Activity Log: who, when, role, stage filter, count, and the exact candidates.
- **Don't open and save the CSV in Excel before uploading it**, because Excel turns the mobile numbers into `9.19963E+11`. To look at it, use Notepad.

`npm test` includes a byte-for-byte check against `samples/bulk_sender_sample.csv`: it rebuilds that file from its names and numbers and compares every byte.

### 7.3 Stage moves and interviewers

- Candidates can be moved to **any** stage, forwards or backwards. The confirmation always says how many are moving, from where and to where.
- Moving into a stage marked "asks for interviewer" (1:1 Aligned) **requires** choosing one interviewer. All candidates in that move get the same interviewer, and it can be changed later per candidate or in bulk.
- When candidates leave 1:1 Aligned, **they keep their interviewer tag**. It can be removed with **Interviewer… → No interviewer**.
- Every move records who did it, the time (IST), the candidate, the from → to stage, and a **bulk action ID**, so a bulk move shows as one entry in the Activity Log.
- Moving candidates who are already in the chosen stage changes nothing for them, and the confirmation says so.

### 7.4 Shortlist tags and test results

- **Tags exist only in Shortlisted.** New candidates start with *No tag*. When a candidate moves to any other stage the tag is removed, and the history notes which tag they had.
- **Tags change only by hand** (the chips, **Tag…** in the selection bar, or **Move these N from X to Y** after an export). There's no timer.
- **The CSV never changes.** Tags are not written into the bulk-sender file, so AI Sensei gets exactly the same columns. Only the file name says the group, e.g. `ZBM_Shortlisted-48h_19-Nov-2026.csv`.
- **Test-results upload:**
  - Accepts CSV or Excel with a *Mobile* column (Name, Percentage and Assessment status are shown when present).
  - Matches by mobile number. Someone in both ZBM and HOS moves in both.
  - Moves everyone in Shortlisted (any tag) to the stage chosen in **Settings → Shortlist tags → Test-results upload**.
  - Leaves alone anyone already in that stage or further, so uploading the same cumulative file again is safe.
  - **People not in the tracker** (by mobile) are **added** to the role in the file name (HTLB-**ZBM**-… or HTLB-**HOS**-…; choose it if the name doesn't say), straight into the test-cleared stage. They get the name, mobile, city, CTC and designation from the file, and show a **From test file** badge. Untick *Add people who aren't in the tracker* to only move people.
  - **Same name in tracker:** if someone with the same name is already in that role (usually the same person who used another number on Naukri), they are **not added** unless you tick *Add these anyway*. Check them and move the existing person by hand.
  - **Later Naukri upload:** when a Naukri row has the same role and mobile as a "from test file" person, it **fills in their details** (email, experience, company, etc.) instead of adding them again. Their stage, tags and history stay. The preview shows them under *From test file*.
  - **Pass mark (optional):** empty means everyone in the file moves. Type e.g. 60 to move only those who scored at least 60%.
  - Each upload is saved in Upload History (type *Test results*) and the Activity Log.
- **Analytics → Which reminder works:** of the candidates who left Shortlisted in the period, how many had each tag at that moment.

### 7.5 Interviewer-list upload

**Upload History → Upload interviewer list.** Drop a booking / calendar export (CSV or Excel) of everyone aligned with one interviewer.

- **Columns** are found by name: name, mobile/phone and email (**any one is enough**), and a booking time (*Start Time*, *booking_at*, *Session Date* + *Session Time*, …). Dates are read day-first (27/11/2026), in India time.
- **Matching order:** **name** first (capitals and extra spaces ignored), then **mobile**, then **email**.
  - Two people with the same name in a role → the mobile / email in the file picks the right one; if it can't, they're listed under *More than one match* and nothing changes.
  - Only first + last name match (e.g. "Prashant Kale" vs "Prashant Suresh Kale") → listed under *Similar name*, used only if you tick it.
- **Choose the interviewer** (Parul, Umer, …). If the file name contains their name (e.g. `Parul_bookings.csv`), they're picked for you.
- **Matched by mobile**, in both ZBM and HOS:
  - Earlier stages → moved to **1:1 Aligned** with that interviewer. The *Found by* column says how each was matched.
  - Already in 1:1 Aligned with **another interviewer** → listed; moved only if you tick *Move these to …*.
  - Already **past** 1:1 Aligned → not moved back.
- **Not in the tracker** → added only when the file has their **name and mobile** (role from the file name, or choose it), straight into 1:1 Aligned with that interviewer, with a *From interviewer list* badge. A later Naukri upload fills in their details. Same-name matches are held back unless ticked, like the test upload.
- **1:1 date:** the booking time is saved and shown in the **1:1 date** column, on phone cards and in the candidate panel.
- **New booking time:** if someone already in 1:1 Aligned comes again with a different time, the new time is saved, and they're marked **Rescheduled** (untick to skip).
- Everything is saved in Upload History (type *Interviewer list*) and the Activity Log. Only admins and team members can upload.

### 7.5b Rescheduled 1:1s

- **Everyone can use it:** admins, team members and interviewer logins. Interviewers can only mark their own candidates.
- **Only in 1:1 Aligned** (any stage that asks for an interviewer). Selected candidates in other stages are skipped, and the message says how many.
- **How:** in ZBM or HOS, click **Rescheduled** / **Not rescheduled** above the table, or tick candidates and use **Rescheduled… → Mark as Rescheduled** (or **Remove Rescheduled**). One candidate: open them and click **Mark Rescheduled**.
- **Clears by itself** when the candidate moves to another stage. Their history keeps "Was rescheduled".
- Shown on the **Dashboard** (per interviewer and in total), in the **Filters** panel, and in the **Activity Log** (filter "Rescheduled 1:1s").

### 7.6 How Analytics counts

All days are India time (IST).
- **Enters a stage:** a candidate enters Shortlisted when uploaded, and any other stage when moved into it.
- **Funnel:** how many candidates entered each stage between From and To, and how many of them have since reached any later stage (skipping a stage counts). For example, Shortlisted → JD Cleared = 38% means 38% of the candidates who entered Shortlisted in the period have moved further.
- **Compared with:** the same number of days just before your From date.
- **Time in stage:** days from entering a stage to leaving it, for stays that started in the period. The median is the typical stay, while a few very long stays pull the average up.
- **Stuck:** in the same stage for more than "max days in a stage" (default 3). The last stage (Webinar Invitation) doesn't count.
- **Bottleneck alerts:**
  - conversion below the minimum % (default 30%), only when at least 5 candidates entered the stage, since tiny numbers give silly percentages
  - a median stay over the day limit
  - any stuck group

  Both limits are set in **Settings → Bottleneck limits**.
- **Interviewer filter:** limits everything to candidates who currently have that interviewer.

### 7.7 Settings
- **Stages:**
  - Rename one, change its colour, reorder with the ↑ / ↓ arrows, add new ones at the end, and choose where new candidates start.
  - Mark which stage asks for an interviewer.
  - A stage can only be deleted when it holds no candidates and isn't the starting stage. Its history stays readable either way.
- **Interviewers:**
  - Add, rename, recolour, or switch on and off.
  - Removing someone who still has candidates switches them off instead, so tags and history are kept.
- **Role keywords:**
  - Add or remove keywords, and choose *Contains* or *Whole word* for each.
  - Use **Try a job title** to test a title before an upload.
- **Shortlist tags:** rename, recolour, reorder (the order is the reminder cycle), add, or delete a tag nobody has. Below it, choose the stage the test-results upload moves people to.
- **Bottleneck limits:** max days in a stage (1–90) and minimum conversion (1–100%).
- **Every settings change** is recorded in the Activity Log.

---

## 8. Using it on a phone

The panel works on phones:
- a menu replaces the top navigation
- candidates appear as cards
- dialogs and filters fit the screen

**To add it to your home screen like an app:**
- **iPhone (Safari):** open the panel, tap **Share → Add to Home Screen**.
- **Android (Chrome):** tap **⋮ → Add to Home screen** (or **Install app**).

---

## 9. Supabase free tier: pausing

A free Supabase project **pauses after about 7 days without activity**. Daily use prevents this.

If it does pause, the login page says **"Can't reach the database"**. To fix it:
1. Log in at **supabase.com** and open the project.
2. Click **Restore project**.
3. Wait a few minutes, then reload the panel.

No data is lost. Free projects get no automatic backups, so consider Supabase Pro once the team relies on the panel daily.

---

## 10. How the data is protected

- **Login and access**
  - **Row Level Security** is on for every table. Without logging in as an active team member, nothing can be read, not even through the public key.
  - Public sign-up is off. Only admins (or the Supabase dashboard) can create accounts.
  - Switched-off users lose access immediately.
- **Data that can't be lost or faked**
  - Candidates, uploads and the Activity Log **can't be deleted** from the panel.
  - An upload never changes an existing candidate's stage.
  - "Who did it" is stamped by the database from the login session, so it can't be faked from the browser.
- **Keys and files**
  - The secret service key is used only on the server, and only after checking the person is an admin.
  - Naukri files are read **in your browser**. Only the cleaned rows are sent to the database.
  - The panel isn't indexed by search engines, and `samples/` (real candidate data) is excluded from git.

---

## 11. Troubleshooting

| Problem | Fix |
|---|---|
| "Can't reach the database" at login | The Supabase project is paused. See section 9. Otherwise, check your internet connection. |
| "Wrong email or password" | Check the address. An admin can set a new password in Settings → Team users. |
| "Your access is switched off" | An admin can click **Switch on** in Settings → Team users. |
| An interviewer sees no candidates | No candidates are tagged with their interviewer yet, or their login is linked to the wrong interviewer. Check **Settings → Team users → Access**. |
| No **Delete…** button | Only admins can delete. |
| A page says a function "does not exist" | A SQL file wasn't run. Run the missing `supabase/migrations` file(s) in order. |
| Settings: "Adding users needs SUPABASE_SERVICE_ROLE_KEY" | Add that variable in Vercel (section 4), then redeploy. |
| The bulk sender rejects the CSV, or numbers look like `9.19963E+11` | The file was opened and saved in Excel. Export again and upload it untouched. |
| Upload says "doesn't look like a Naukri export" | Use the candidate export from Naukri. The file needs at least *Job Title*, *Name* and a phone or email column. |
| An upload shows "Stopped part-way" | Upload the same file again. Saved candidates are skipped as exact duplicates, and only the missing ones are added. |
| No **Upload test results** button, or no tag chips | Run `0008_shortlist_tags_and_test_results.sql`. Interviewer logins never see them. |
| Test upload adds many people the first time | Normal: the file holds every result since October. Re-uploading it later adds nobody twice (matched by mobile). |
| Dashboard "New today" jumped after a test upload | People added from the test file count as new that day. |
| Test upload: "No Mobile column" | The file needs a column called Mobile (or Phone / Mobile Number). |
| Log out does nothing | Fixed in this version. Update the site, then press Ctrl+F5 (or close and reopen the tab) once. |
| Vercel build failed | **Vercel → Deployments →** click the failed one and read the red error. Usually a file was missed in the GitHub upload, so upload the full folder again. |

---

## 12. For developers

**Run locally:**
1. Install Node.js LTS.
2. Copy `.env.example` to `.env.local` and fill it in.
3. Run `npm install`, then `npm run dev`.
4. Open http://localhost:3000.

**Tests:** `npm test` runs about 50 checks:
- the Naukri parser, including a test against `samples/naukri_sample.xlsx` when present
- the duplicate rules and the filters
- the history wording and the bottleneck rules
- a **byte-for-byte** comparison of the bulk-sender export with `samples/bulk_sender_sample.csv`

**Brand:** colours and names are in `src/lib/brand.ts` and `src/app/globals.css`. The logos are in `public/brand/`, and the app icons in `src/app/icon.png`, `apple-icon.png` and `favicon.ico`.

```
supabase/migrations/        SQL files 0001–0019: run in order (one new file per release)
apps-script/Mailer.gs       the Google Apps Script that sends the Mail page's emails
src/app/(app)/mail/         Mail page, one candidate's compose page, and the server-only send actions
src/app/mail-name/          public, signed name pictures for the welcome email
src/components/mail/        Mail list, compose form + previews, mail-service check
src/lib/mail/               welcome-email template + filling-in, Letter of Intent (data, wording, PDF), Apps Script client
public/email/               the 5 pictures the email loads (must stay public)
src/app/login/              sign-in page
src/app/(app)/              logged-in pages: zbm, hos, dashboard, analytics, uploads, activity, settings
src/app/(app)/settings/     settings page + server-only team-user actions
src/components/             navigation, frosted backdrop, page header, ui/ building blocks
src/components/candidates/  ZBM/HOS table, filters, columns, export, move dialogs, candidate panel
src/components/upload/      upload page: drop zone, preview, decisions
src/components/analytics/   charts, funnel, time in stage, stuck list
src/components/activity/    Activity Log
src/components/settings/    Settings tabs
src/lib/naukri/             reading Naukri files, cleaning, role detection, duplicate checks, import
src/lib/export/             bulk-sender CSV builder
src/lib/candidates/         filter definitions, history wording
src/lib/analytics/          bottleneck rules
src/lib/supabase/           database connection (browser, server, middleware)
samples/                    your Naukri and bulk-sender samples (not committed)
```

## Finding people and the Review tab (Sunflower)

Run **`0022_find_people.sql`** in Supabase (SQL editor) once. Then:

- **Search** (every list, the Test tab, WhatsApp, Global search): every word you type must be somewhere, in any order; small spelling differences are allowed (4+ letters); a mobile matches with or without +91, spaces or dashes; dots are ignored.
- **The 2-hourly test sync** finds each person by mobile (main or alternate), then by email. Found by email with a new mobile: that mobile is kept as their alternate mobile.
  - Same mobile/email but in the **other role** (took the HOS test, applied for ZBM): not added again; it goes to **Review**.
  - Not found, but the **name looks like** someone here (same words in another order, or one name inside the other, e.g. "Amit Kumar" and "Amit Kumar Sharma"): not added; it goes to **Review**.
  - Nobody like them: added as before.
- **Review tab** (admins only): for each case choose *Move to HOS/ZBM* or *Same person*, *Different person: add as new*, or *Ignore*. The sync follows the choice; the test result applies straight away and the 1:1 is booked on the next sync. The **Duplicates** list shows records with the same mobile or email (within a role, or where one came from a test file or was added by hand): delete the extra one or mark them as different people.
- **Test tab → "Submitted, no 1:1"**: everyone who submitted without a 1:1, with the reason (submitted before the automatic 1:1s started, score under the mark, no email, waiting on Review, not in the tracker, no slot, booking refused…).

## Reschedule, rebook and staying in step with Day.Schedule (Tulip)

Run **`0023_reschedule.sql`** in Supabase (SQL editor) once. Then:

- **Every session has four buttons**: Selected, Rejected, No-show and **Reschedule**. Marking a session that hasn't happened yet asks you to confirm first.
- **Reschedule** shows the interviewer's free times (free on Day.Schedule *and* inside the working hours; the first one is the next free time). Pick one and the same Day.Schedule booking moves (same Zoom link): the old time is freed at once, the session shows only at its new time, Day.Schedule emails the person and the **rescheduled** WhatsApp goes out straight away (9 am – 9 pm; otherwise the next morning).
- **Rebook** (after a No-show): a session still ahead simply moves to the next free time; a session that's over gets a new booking and the old one disappears from the day list (it still counts as a no-show in Numbers). The **rebooked** WhatsApp goes out straight away.
- **Three WhatsApps**, set per role in **Settings → 1:1**: the first booking (aligned), *After "Reschedule"* (`htlb_1on1_hos_rescheduled` / `htlb_1on1_zbm_rescheduled` templates) and *After "Rebook"*. An empty box uses the first-booking campaign.
- **Working hours are written to Day.Schedule** when you save them (each interviewer's default schedule, breaks cut out, date exceptions included). Change hours in the tracker, not on Day.Schedule, so both always agree; sessions that no longer fit are listed with one-click Move as before, and get the rescheduled WhatsApp.
- **In step with Day.Schedule**: the 1:1 tab checks Day.Schedule when it opens and every 2 minutes while it's open (at most once a minute for the whole team), and every sync reads all pages from 2 days ago to 60 days ahead. New bookings are added, moved ones get their new time (and the rescheduled WhatsApp), and sessions cancelled or deleted on Day.Schedule are marked cancelled.

## The 1-hour reminder (Ushiki)

1. Run **`0024_reminders.sql`** in Supabase once.
2. In AI Sensy, make an API campaign per role with the approved `htlb_1on1_hos_reminder` / `htlb_1on1_zbm_reminder` template, and put its name in **Settings → 1:1 → Reminder before the session**. Template values: first name, time, Zoom link. Empty = no reminder.
3. Paste the new `apps-script/OneOneSync.gs` into the sheet's Apps Script and run **installTrigger** once: it adds `remindNow`, every 10 minutes, next to the 2-hourly sync.

Each session gets one reminder for its time, about 60 minutes before (Settings → 1:1 → *Reminder before the session (minutes)*), only between the WhatsApp sending hours. A session moved to another time gets a new reminder for the new time. No reminder for cancelled or already marked sessions, sessions starting in under 5 minutes, or people whose booking/rescheduled message went out less than 30 minutes earlier. On the 1:1 tab a bell shows who got theirs.

## In-house 1:1s with Zoom (Violet)

Day.Schedule is no longer needed for new 1:1s. Run **`0025_zoom.sql`** in Supabase once. Then:

- **Each interviewer attaches their own Zoom** once: **Settings → Zoom** (team members and admins) or **My Zoom** (interviewer logins). The page has the 6 steps: make a *Server-to-Server OAuth* app called "HTLB Tracker" on your own Zoom account (marketplace.zoom.us → Developers → Build App), add the meeting and user scopes, activate it, and paste its Account ID, Client ID and Client Secret with your Zoom login email. *Test & attach* checks them and makes (and deletes) a test meeting. The secret is stored encrypted (AES-256-GCM, key from `ZOOM_ENCRYPTION_KEY`, or derived from `SUPABASE_SERVICE_ROLE_KEY` if that isn't set); nobody can read it back. Admins can attach for anyone.
- **Test first**: each connected Zoom has *Make test meeting* (a real meeting, no candidate; optional 1:1 WhatsApp with the link to your own mobile) and *Delete test meeting*.
- **Settings → 1:1 → New 1:1s are made with: Zoom, in-house** (switch it once the test works; until then bookings stay on Day.Schedule). The tracker takes the next free time inside the working hours (minus every session that interviewer already has, breaks and Monday off included), shares sessions between the interviewers switched on (1:1 Aligned tab; only those with Zoom attached can be switched on), and makes a Zoom meeting in that interviewer's account (10 minutes, no waiting room; people who join early wait for the interviewer to start it). The WhatsApp and the reminder carry the link. An email is no longer needed to book.
- **Reschedule / Rebook / move outside hours** move the same Zoom meeting (same link). Admins can also pick **With: another interviewer** in the Reschedule window (anyone with Zoom attached): a new meeting is made in their Zoom (new link), the old Zoom meeting is deleted or the old Day.Schedule booking cancelled quietly, the person moves to that interviewer, and the rescheduled WhatsApp goes out. Free Zoom limits: 100 meetings made or moved per interviewer per day; meetings end at 40 minutes.
- Sessions already booked on Day.Schedule keep their links and finish as before. Once none are left, `DAYSCHEDULE_API_KEY` can be removed from Vercel.

**Interviewer logins** now see only **My 1:1s**, **My candidates** (theirs only), **My Zoom**, and Mail if allowed. Every other page sends them to My 1:1s.

## Starred (Wisteria)

Run **`0026_starred.sql`** once. Every candidate list (All, ZBM, HOS, My candidates) has a ☆ in front of each name: click it to star the person (top for sales), click again to remove it. Several at once: select them, then **Star… → Star them / Remove the star**. The candidate panel has the star too. The **Starred** tab lists everyone starred (both roles, with the usual search, filters, export and bulk actions); the filter panel also has *Starred / Not starred*. Stars are shared by the whole team; interviewer logins can star their own candidates and see those in their Starred tab.
