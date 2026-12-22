/**
 * HTLB Systems: automatic 1:1s (release "Rose").
 *
 * Every 2 hours (day and night, laptop off) this script sends the portal's assessment sheet to the
 * Candidate Tracker, which then: updates test results, books the next free 1:1 on Day.Schedule for
 * everyone new at 50%+, and sends the "your 1:1 is aligned" WhatsApp (held until 9 am at night).
 * It also lets the tracker's "Sync now" button read the sheet. Setup: README → "Automatic 1:1s".
 *
 * Script properties (Project Settings → Script properties):
 *   SHARED_SECRET = the same long random text as ONEONE_SYNC_SECRET in Vercel (never paste it in the code)
 *   TRACKER_URL   = https://htlb-dashboard.vercel.app
 *   SHEET_ID      = the assessment sheet's id (from its link)   [optional: defaults to the HTLB sheet]
 *   SHEET_NAME    = the tab to read                               [optional: defaults to the first tab]
 *
 * Then run installTrigger() once (Run ▶; again after pasting a new version), and Deploy → New deployment → Web app →
 * Execute as: Me · Who has access: Anyone. Put that web app URL in Vercel as ONEONE_SHEET_URL.
 */

var DEFAULT_SHEET_ID = '17XLnQpPVAhZeoynPKfS_QmAj36r1In3ZACQhlV5mLBo';

function props_() {
  return PropertiesService.getScriptProperties();
}

function readValues_() {
  var id = props_().getProperty('SHEET_ID') || DEFAULT_SHEET_ID;
  var ss = SpreadsheetApp.openById(id);
  var name = props_().getProperty('SHEET_NAME');
  var sheet = name ? ss.getSheetByName(name) : ss.getSheets()[0];
  if (!sheet) throw new Error('No tab called "' + name + '" in the sheet.');
  // Display values: dates and times exactly as the portal shows them ("16 Dec 2026, 4:14 pm IST").
  return sheet.getDataRange().getDisplayValues();
}

/** Runs every 2 hours (installTrigger) — and by hand from the editor to test. */
function syncNow() {
  var secret = props_().getProperty('SHARED_SECRET');
  var url = (props_().getProperty('TRACKER_URL') || '').replace(/\/+$/, '');
  if (!secret || secret.length < 24) throw new Error('Set SHARED_SECRET in Project Settings → Script properties.');
  if (!url) throw new Error('Set TRACKER_URL in Project Settings → Script properties.');

  var values = readValues_();
  var payload = JSON.stringify({ values: values });
  // The tracker books a few people per call and answers more: true until everyone is done.
  for (var i = 0; i < 8; i++) {
    var res = UrlFetchApp.fetch(url + '/api/oneone/sync', {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + secret },
      payload: payload,
      muteHttpExceptions: true,
    });
    var code = res.getResponseCode();
    var body = {};
    try { body = JSON.parse(res.getContentText()); } catch (e) { body = { ok: false, error: res.getContentText().slice(0, 200) }; }
    console.log('Call ' + (i + 1) + ': HTTP ' + code + ' ' + JSON.stringify(body));
    if (code !== 200 || !body.more) break;
    Utilities.sleep(2000);
  }
}

/** Runs every 10 minutes (installTrigger): sends the 1-hour WhatsApp reminders that are due. */
function remindNow() {
  var secret = props_().getProperty('SHARED_SECRET');
  var url = (props_().getProperty('TRACKER_URL') || '').replace(/\/+$/, '');
  if (!secret || !url) throw new Error('Set SHARED_SECRET and TRACKER_URL in Project Settings → Script properties.');
  var res = UrlFetchApp.fetch(url + '/api/oneone/reminders', {
    method: 'post',
    headers: { Authorization: 'Bearer ' + secret },
    muteHttpExceptions: true,
  });
  console.log('Reminders: HTTP ' + res.getResponseCode() + ' ' + res.getContentText().slice(0, 300));
}

/**
 * Run once: syncNow every 2 hours and remindNow every 10 minutes (removes older copies first).
 * Run it again after pasting a new version of this script.
 */
function installTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    var f = t.getHandlerFunction();
    if (f === 'syncNow' || f === 'remindNow') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('syncNow').timeBased().everyHours(2).create();
  ScriptApp.newTrigger('remindNow').timeBased().everyMinutes(10).create();
  console.log('Done: syncNow every 2 hours, remindNow every 10 minutes.');
}

/** The tracker's "Sync now" button reads the sheet through here (shared secret required). */
function doPost(e) {
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var secret = props_().getProperty('SHARED_SECRET');
    if (!secret || secret.length < 24) return reply_({ ok: false, error: 'The sheet script has no SHARED_SECRET yet.' });
    if (req.secret !== secret) return reply_({ ok: false, error: 'Not authorised: the shared secret does not match ONEONE_SYNC_SECRET.' });
    if (req.action === 'rows') return reply_({ ok: true, values: readValues_() });
    if (req.action === 'ping') return reply_({ ok: true });
    return reply_({ ok: false, error: 'Unknown action.' });
  } catch (err) {
    return reply_({ ok: false, error: String((err && err.message) || err) });
  }
}

function reply_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
