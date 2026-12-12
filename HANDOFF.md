# Handoff: Mail features (for the person deploying, and their Claude Code)

Read this first, then `README.md` → "Mail setup". Do not commit secrets.

## What this branch (`mail-section`) adds
`main` is already merged into it.

- **Assessment email** (Round 1 JD & Assessment), sent from `hr@htlbsystems.com`: preview, test send, real send, resend.
- **Mail → JD & Assessment**: filter, tick and send in one go (one after another from the browser, max 50 a batch, about 100 a day on that account).
- **Job description PDFs** in `src/lib/mail/assets/` are attached unchanged (`jd-ZBM.pdf`, `jd-HOS.pdf`).
- **Settings → Email content** (admins): role title, assessment link, shortlisting code, pass score, deadline hours, optional extra JD text.
- The welcome + LOI email now shares one layout with the assessment email; a snapshot test keeps its output unchanged.
- Not built: offer letter sender (placeholder tab), CSV bulk upload, background send queue. Briefs for these are not in the repo.

## To go live
1. Open a pull request from `mail-section` into `main`, review, merge.
2. In Vercel → Settings → Environment Variables, add the values from the `.env.handoff` file (sent privately, never through Git), then redeploy. Do not add `PUBLIC_APP_URL` on Vercel.
3. In Supabase → SQL Editor, check that `0017_whatsapp.sql` and `0018_test_progress.sql` have been run. `0019_email_types.sql` **has already been run** (under its old number, 0017); running it again is safe.
4. As an admin, check Settings → Email content.
5. Send yourself a test for one ZBM and one HOS candidate: banner, name picture and PDF should all appear.

## To run it locally
`npm install`, put the Supabase keys (`.env.example`) and the `.env.handoff` lines into `.env.local`, then `npm run dev`.

## Things that will bite
- `MAIL_APPS_SCRIPT_SECRET` also signs the name picture link (`/mail-name/...`). It must be identical on Vercel and on any laptop that sends, or the name picture is missing. A laptop also needs `PUBLIC_APP_URL=<live dashboard address>`.
- Each secret must equal the `SHARED_SECRET` script property of its Apps Script deployment (`apps-script/Mailer.gs`, same code in both Google accounts: recruitments and HR).
- Email pictures load from `EMAIL_ASSET_BASE_URL`. A new picture must be uploaded there too (`htlbsystems.com/email/`); `banner-offer.gif` is not uploaded yet.
- Real sends go to real candidates. Test with the "Send test to" button, or set `EMAIL_DRY_RUN=true`.
