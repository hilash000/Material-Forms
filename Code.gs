/**
 * Materials Request Form - Google Apps Script backend (v2)
 *
 * SETUP
 * 1. Open your Google Sheet > Extensions > Apps Script. Delete the sample code,
 *    paste this whole file, and click Save.
 * 2. Deploy > New deployment > gear icon > Web app.
 *      Execute as: Me      Who has access: Anyone
 *    Copy the Web app URL (ends in /exec).
 * 3. After changing this code later: Deploy > Manage deployments > pencil icon >
 *    New version > Deploy. The URL stays the same.
 *
 * NOTES
 * - No passcodes: anyone who has the form link can add, edit, delete and change status.
 * - The Requests tab is the database. Do not add or delete rows by hand (each row needs
 *   its ID in column N). Use the form instead.
 * - All input is validated and clipped here, and text is stored as plain text so values
 *   such as "=IMPORTXML(...)" can never run as spreadsheet formulas.
 */
var SPREADSHEET_ID = '1SxmuErj2ijnPgDb0HnIziPJ678vYKO29FxeDwolh9Ss';
var STATUSES = ['pending', 'ordered', 'issued', 'done'];
var MAX_ITEMS = 50;
var LIMITS = { sr: 30, wo: 30, code: 40, desc: 300, loc: 80, asset: 80, by: 60 };
var ID_RE = /^[A-Za-z0-9_-]{6,60}$/;
var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/* ---------- Entry points ---------- */
function doGet() { return out({ ok: true, info: 'Materials Request API is running' }); }

function doPost(e) {
  var locked = false, lock = LockService.getScriptLock();
  try {
    var b = JSON.parse(e.postData.contents);
    if (b.action !== 'list') { lock.waitLock(20000); locked = true; } // reads do not queue behind writes
    return out(handle(b));
  } catch (err) {
    console.error(err);
    return out({ error: String(err && err.message || err) });
  } finally {
    if (locked) { try { lock.releaseLock(); } catch (x) {} }
  }
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function handle(b) {
  switch (b.action) {
    case 'list': {
      var p = { requests: readRequests(), stock: readStock() };
      var h = digest(JSON.stringify(p));
      if (b.h && b.h === h) return { same: true };      // nothing changed: tiny reply
      p.h = h;
      return p;
    }
    case 'add':    return addRows(b.items);
    case 'update': return updateRow(cleanItem(b.item));
    case 'delete': return deleteRow(b.id);
    case 'stock':  return saveStock(b.item);
    default: throw new Error('Unknown action');
  }
}

function digest(s) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, s, Utilities.Charset.UTF_8));
}

/* ---------- Validation ---------- */
function txt(v, n) {
  return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);
}

function cleanStatus(s) {
  s = String(s || '').toLowerCase().replace(/[^a-z]/g, '');
  return STATUSES.indexOf(s) >= 0 ? s : 'pending';
}

function cap(s) { s = String(s || 'pending'); return s.charAt(0).toUpperCase() + s.slice(1); }

function cleanItem(o) {
  if (!o || typeof o !== 'object') throw new Error('Bad request');
  var it = {
    id: String(o.id || ''), ts: Number(o.ts) || Date.now(),
    sr: txt(o.sr, LIMITS.sr), wo: txt(o.wo, LIMITS.wo), code: txt(o.code, LIMITS.code), desc: txt(o.desc, LIMITS.desc),
    loc: txt(o.loc, LIMITS.loc), asset: txt(o.asset, LIMITS.asset), by: txt(o.by, LIMITS.by),
    qty: Math.floor(Number(o.qty)), prio: o.prio === 'urgent' ? 'urgent' : 'normal',
    date: String(o.date || ''), status: cleanStatus(o.status)
  };
  if (!ID_RE.test(it.id)) throw new Error('Bad id');
  if (!it.sr || !it.wo || !it.code || !it.desc) throw new Error('Missing field');
  if (!(it.qty >= 1 && it.qty <= 100000)) throw new Error('Bad quantity');
  if (!DATE_RE.test(it.date)) throw new Error('Bad date');
  return it;
}

/* ---------- Sheet helpers ---------- */
function book() { return SpreadsheetApp.openById(SPREADSHEET_ID); }

function reqSheet() {
  var s = book().getSheetByName('Requests') || book().insertSheet('Requests');
  if (!s.getRange('N1').getValue()) s.getRange('N1:O1').setValues([['ID', 'Created (ms)']]);
  return s;
}

/* IDs in column N (row 1 is the header). The Month key formula in column M is ignored. */
function idColumn(s) { return s.getRange(1, 14, s.getMaxRows(), 1).getValues(); }

function lastRow(s) {
  var v = idColumn(s);
  for (var i = v.length - 1; i >= 1; i--) if (v[i][0] !== '') return i + 1;
  return 1;
}

function findRow(s, id) {
  var v = idColumn(s);
  for (var i = 1; i < v.length; i++) if (String(v[i][0]) === String(id)) return i + 1;
  return 0;
}

/* Text columns are stored as plain text so nothing typed can run as a formula.
   Date (B) and Qty (G) keep their own types. */
function plainText(s, row, n) {
  [['A', 'A'], ['C', 'F'], ['H', 'L'], ['N', 'N']].forEach(function (c) {
    s.getRange(c[0] + row + ':' + c[1] + (row + n - 1)).setNumberFormat('@');
  });
}

/* ---------- Requests ---------- */
function readRequests() {
  var s = reqSheet(), n = lastRow(s);
  if (n < 2) return [];
  var tz = book().getSpreadsheetTimeZone(), rows = s.getRange(2, 1, n - 1, 15).getValues(), res = [];
  rows.forEach(function (r) {
    if (r[13] === '') return;
    var d = r[1] instanceof Date ? Utilities.formatDate(r[1], tz, 'yyyy-MM-dd') : String(r[1]);
    res.push({
      id: String(r[13]), ts: Number(r[14]) || 0,
      sr: String(r[2]), wo: String(r[3]), code: String(r[4]), desc: String(r[5]),
      qty: Number(r[6]) || 0, loc: String(r[7]), asset: String(r[8]), by: String(r[9]),
      prio: String(r[10]).toLowerCase() === 'urgent' ? 'urgent' : 'normal',
      date: d, month: d.slice(0, 7), status: cleanStatus(r[11])
    });
  });
  return res;
}

/* Safe to retry: an item whose ID is already in the sheet is skipped, never duplicated. */
function addRows(items) {
  if (!items || !items.length) throw new Error('Nothing to add');
  if (items.length > MAX_ITEMS) throw new Error('Too many items in one request');
  var clean = items.map(cleanItem);
  var s = reqSheet(), tz = book().getSpreadsheetTimeZone();
  var have = {};
  idColumn(s).forEach(function (r) { if (r[0] !== '') have[String(r[0])] = 1; });
  var fresh = clean.filter(function (o) { return !have[o.id]; });
  if (!fresh.length) return { ok: true, added: 0 };
  var start = lastRow(s) + 1, n = fresh.length;
  if (start + n - 1 > s.getMaxRows()) s.insertRowsAfter(s.getMaxRows(), n + 200);
  var a = [], ids = [];
  fresh.forEach(function (o) {
    var p = o.date.split('-'), d = new Date(+p[0], +p[1] - 1, +p[2]);
    a.push([Utilities.formatDate(d, tz, 'MMMM yyyy'), d, o.sr, o.wo, o.code, o.desc, o.qty, o.loc, o.asset, o.by,
            o.prio === 'urgent' ? 'Urgent' : 'Normal', cap('pending')]);
    ids.push([o.id, o.ts]);
  });
  plainText(s, start, n);
  s.getRange(start, 2, n, 1).setNumberFormat('yyyy-mm-dd');
  s.getRange(start, 1, n, 12).setValues(a);
  s.getRange(start, 14, n, 2).setValues(ids);
  return { ok: true, added: n };
}

function updateRow(o) {
  var s = reqSheet(), r = findRow(s, o.id);
  if (!r) throw new Error('Request not found');
  plainText(s, r, 1);
  s.getRange(r, 3, 1, 10).setValues([[o.sr, o.wo, o.code, o.desc, o.qty, o.loc, o.asset, o.by,
    o.prio === 'urgent' ? 'Urgent' : 'Normal', cap(o.status)]]);
  return { ok: true };
}

function deleteRow(id) {
  if (!ID_RE.test(String(id || ''))) throw new Error('Bad id');
  var s = reqSheet(), r = findRow(s, id);
  if (r) s.deleteRow(r);
  return { ok: true };
}

/* ---------- Stock levels (Stock tab) ---------- */
function stockSheet() {
  var s = book().getSheetByName('Stock');
  if (!s) { s = book().insertSheet('Stock'); s.getRange('A1:D1').setValues([['Key', 'Item code', 'Stock on hand', 'Reorder level']]); }
  return s;
}

function readStock() {
  var s = stockSheet(), n = s.getLastRow();
  if (n < 2) return [];
  return s.getRange(2, 1, n - 1, 4).getValues().filter(function (r) { return r[0] !== ''; }).map(function (r) {
    return { id: String(r[0]), code: String(r[1]), onhand: r[2], level: r[3] };
  });
}

function num(v) {
  if (v === '' || v == null) return '';
  v = Number(v);
  if (!isFinite(v) || v < 0 || v > 1e9) throw new Error('Bad number');
  return v;
}

function saveStock(o) {
  if (!o || typeof o !== 'object') throw new Error('Bad request');
  var key = txt(o.id, 100), code = txt(o.code, LIMITS.code);
  if (!key) throw new Error('Bad key');
  var s = stockSheet(), n = s.getLastRow(), row = 0;
  if (n >= 2) {
    var keys = s.getRange(2, 1, n - 1, 1).getValues();
    for (var i = 0; i < keys.length; i++) if (String(keys[i][0]) === key) { row = i + 2; break; }
  }
  if (!row) row = n + 1;
  s.getRange(row, 1, 1, 2).setNumberFormat('@');
  s.getRange(row, 1, 1, 4).setValues([[key, code, num(o.onhand), num(o.level)]]);
  return { ok: true };
}
