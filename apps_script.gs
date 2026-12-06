/**
 * M45 · Đánh giá độ khó cuboid: backend Google Sheets cho bản github.io.
 *
 * Cài đặt (làm 1 lần):
 *  1. Tạo Google Sheet mới (vd "M45 ratings") → Extensions (Tiện ích mở rộng) → Apps Script.
 *  2. Xoá code mẫu, dán toàn bộ file này, bấm Save.
 *  3. (Tuỳ chọn) đặt TEAM_CODE bên dưới, rồi đặt requireCode: true trong config.js của web.
 *  4. Deploy → New deployment → Select type: Web app
 *       Execute as: Me    ·    Who has access: Anyone
 *     → Deploy → cấp quyền → copy "Web app URL" (dạng https://script.google.com/macros/s/.../exec).
 *  5. Dán URL đó vào config.js (sheetUrl) rồi push lại lên GitHub.
 *  Khi sửa file này: Deploy → Manage deployments → Edit → Version: New version (URL giữ nguyên).
 *
 * Dữ liệu nằm ở tab "ratings", mỗi dòng = 1 người × 1 track (chấm lại thì ghi đè dòng cũ).
 */
const TEAM_CODE = '';            // để trống = ai có link cũng chấm được
const SHEET = 'ratings';
const HEAD = ['rid', 'name', 'pid', 'eligible or not', 'difficulty', 'parts', 'reasons', 'conf', 'note', 'sec', 'at', 'updated'];
const ELIG = ['ok', 'prior', 'no'];
const PARTS = ['lengh', 'width', 'height', 'yaw', 'in-depth focus'];
const REASONS = ['LOW_PTS', 'SINGLE_FACE', 'OCCLUDED', 'FAR_RANGE', 'TRUNCATED', 'MERGED', 'NIGHT_RAIN',
                 'AMBIGUOUS_CLASS', 'TRACK_INCONSISTENT', 'GT_SUSPECT'];

function sheet_() {
  const ss = SpreadsheetApp.getActive();
  let s = ss.getSheetByName(SHEET);
  if (!s) {
    s = ss.insertSheet(SHEET);
    s.getRange(1, 1, 1000, HEAD.length).setNumberFormat('@');   // lưu tất cả dạng chữ, tránh Sheets tự đổi kiểu
    s.getRange(1, 1, 1, HEAD.length).setValues([HEAD]).setFontWeight('bold');
    s.setFrozenRows(1);
  }
  return s;
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

// Chặn công thức (=, +, -, @) bị Sheets thực thi khi người khác mở file
function txt_(v, max) {
  let t = String(v == null ? '' : v).replace(/[\r\n\t]+/g, ' ').slice(0, max);
  if (/^[=+\-@]/.test(t)) t = "'" + t;
  return t;
}

function list_(v, allowed) {
  return String(v || '').split('|').filter(x => allowed.indexOf(x) >= 0).join('|');
}

function doGet() {
  const v = sheet_().getDataRange().getValues();
  const h = v.shift();
  const rows = v.filter(r => r[0]).map(r => {
    const o = {};
    h.forEach((k, i) => { o[k] = String(r[i]).replace(/^'/, ''); });
    return o;
  });
  return json_({ ok: true, rows: rows });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const b = JSON.parse(e.postData.contents);
    if (TEAM_CODE && String(b.code || '') !== TEAM_CODE) return json_({ ok: false, error: 'code' });
    if (!/^r[a-z0-9]{10,30}$/.test(String(b.rid))) return json_({ ok: false, error: 'rid không hợp lệ' });
    if (!/^P\d{3}$/.test(String(b.pid))) return json_({ ok: false, error: 'pid không hợp lệ' });
    if (ELIG.indexOf(b.e) < 0) return json_({ ok: false, error: 'thiếu "đủ điều kiện"' });
    const d = Math.round(Number(b.d) || 0);
    if (d < 0 || d > 5) return json_({ ok: false, error: 'độ khó phải 0–5' });
    const name = txt_(b.name, 40);
    if (!name) return json_({ ok: false, error: 'thiếu tên' });
    const row = [b.rid, name, b.pid, b.e, String(d), list_(b.parts, PARTS), list_(b.reasons, REASONS),
                 ['low', 'mid', 'high'].indexOf(b.conf) >= 0 ? b.conf : '', txt_(b.note, 1000),
                 String(Math.max(0, Math.min(36000, Math.round(Number(b.sec) || 0)))), txt_(b.at, 40),
                 new Date().toISOString()];
    const s = sheet_();
    const v = s.getDataRange().getValues();
    let at = -1;
    for (let i = 1; i < v.length; i++) if (v[i][0] === b.rid && v[i][2] === b.pid) { at = i + 1; break; }
    if (at > 0) s.getRange(at, 1, 1, row.length).setValues([row]);
    else s.getRange(s.getLastRow() + 1, 1, 1, row.length).setNumberFormat('@').setValues([row]);
    return json_({ ok: true });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}
