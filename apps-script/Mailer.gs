/**
 * HTLB Systems: mail sender for the Candidate Tracker's Mail page.
 *
 * The dashboard builds the email (and the Letter of Intent PDF) and posts it here; this script sends it
 * with Gmail from the Google account that deploys it (free). Setup: README → "Mail setup".
 * It needs only Gmail permission. (The candidate's name picture is served by the dashboard itself.)
 *
 *   Script property SHARED_SECRET  = the same long random text as MAIL_APPS_SCRIPT_SECRET in Vercel.
 *   Deploy → New deployment → Web app → Execute as: Me · Who has access: Anyone.
 *
 * "Anyone" is needed because the dashboard's server calls it without a Google login; the shared secret is
 * what keeps everyone else out. Never paste the secret into the code here.
 */

var EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
var MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;

function doPost(e) {
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var secret = PropertiesService.getScriptProperties().getProperty('SHARED_SECRET');
    if (!secret || secret.length < 24) {
      return reply_({ ok: false, error: 'The mail script has no SHARED_SECRET yet (Apps Script → Project Settings → Script properties).' });
    }
    if (req.secret !== secret) return reply_({ ok: false, error: 'Not authorised: the shared secret does not match MAIL_APPS_SCRIPT_SECRET.' });

    if (req.action === 'ping') {
      return reply_({
        ok: true,
        account: Session.getEffectiveUser().getEmail(),
        remainingQuota: MailApp.getRemainingDailyQuota(),
        aliases: GmailApp.getAliases(),
      });
    }
    if (req.action === 'send') return reply_(send_(req));
    return reply_({ ok: false, error: 'Unknown action.' });
  } catch (err) {
    return reply_({ ok: false, error: String((err && err.message) || err) });
  }
}

function send_(req) {
  var to = String(req.to || '').trim();
  if (!EMAIL_RE.test(to)) return { ok: false, error: 'The recipient address looks wrong: "' + to + '"' };
  var cc = String(req.cc || '').split(/[,;]/).map(function (s) { return s.trim(); }).filter(String);
  for (var i = 0; i < cc.length; i++) {
    if (!EMAIL_RE.test(cc[i])) return { ok: false, error: 'A CC address looks wrong: "' + cc[i] + '"' };
  }
  if (!req.subject || !req.html) return { ok: false, error: 'The email has no subject or body.' };
  if (MailApp.getRemainingDailyQuota() < 1 + cc.length) {
    return { ok: false, error: "Today's email limit for this Google account is used up. Try again tomorrow." };
  }

  var options = { htmlBody: String(req.html), name: String(req.fromName || 'HTLB Systems') };
  if (cc.length) options.cc = cc.join(',');
  if (req.replyTo) options.replyTo = String(req.replyTo);

  // Send as another address only if it's set up in Gmail → Settings → Accounts → "Send mail as".
  var me = Session.getEffectiveUser().getEmail();
  var from = String(req.from || '').trim();
  if (from && from.toLowerCase() !== String(me).toLowerCase()) {
    var aliases = GmailApp.getAliases().map(function (a) { return a.toLowerCase(); });
    if (aliases.indexOf(from.toLowerCase()) < 0) {
      return { ok: false, error: from + ' is not a "Send mail as" address of ' + me + '. Add it in Gmail settings or clear MAIL_FROM_ADDRESS.' };
    }
    options.from = from;
  }

  var attachments = [];
  var total = 0;
  (req.attachments || []).forEach(function (a) {
    var bytes = Utilities.base64Decode(String(a.base64 || ''));
    total += bytes.length;
    attachments.push(Utilities.newBlob(bytes, String(a.mimeType || 'application/octet-stream'), String(a.name || 'attachment')));
  });
  if (total > MAX_ATTACHMENT_BYTES) return { ok: false, error: 'The attachments are too large.' };
  if (attachments.length) options.attachments = attachments;

  // Sent directly, exactly like the original tested script. (Going through a Gmail draft can make Gmail tidy the
  // HTML and drop the <style> block that keeps the name white in Gmail's iPhone dark mode.)
  GmailApp.sendEmail(to, String(req.subject), String(req.text || ''), options);
  return { ok: true, messageId: null, remainingQuota: MailApp.getRemainingDailyQuota() };
}

function reply_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Run this once from the editor (Run ▶ authorize) to grant Gmail access before deploying. */
function authorize() {
  Logger.log('Sending as ' + Session.getEffectiveUser().getEmail() + ', ' + MailApp.getRemainingDailyQuota() + ' emails left today, aliases: ' + GmailApp.getAliases().join(', '));
}
