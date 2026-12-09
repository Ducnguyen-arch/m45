/**
 * M45 · Đánh giá độ khó cuboid: backend Google Sheets cho bản github.io.  Bản v3 (09/12/2026).
 *
 * v3 so với v2: thêm 3 cột cuboid blind (task 6.6): box = "x,y,z,w,l,h,yaw" trong hệ box GT, bsec = giây gán box,
 *   unsure = cờ không chắc. Sheet bản cũ được bổ sung tiêu đề cột tự động, dữ liệu cũ giữ nguyên.
 *
 * v2 so với v1:
 *  - Đọc/ghi theo VỊ TRÍ cột, không theo tên cột: đổi tiêu đề cột trong Sheet cho dễ đọc thoải mái,
 *    web vẫn nhận đúng (v1 bị lỗi khi tiêu đề e/d bị đổi thành "eligible or not"/"difficulty").
 *  - Mã "thành phần khó" phải khớp với web: len, wid, hei, yaw, ctr. Đừng đổi danh sách PARTS.
 *  - Thêm 3 cột cho thí nghiệm H4: cond (1 hoặc 10 sweep khi lưu), ms (đã xem 10 sweep: 0/1), h4g (nhóm A/B).
 *    Sheet cũ được bổ sung tiêu đề 3 cột này tự động, dữ liệu cũ giữ nguyên.
 *
 * Cập nhật bản đang chạy: dán đè toàn bộ file này vào Apps Script → Save →
 *   Deploy → Manage deployments → bút chì → Version: New version → Deploy. URL giữ nguyên.
 * Cài mới: Extensions → Apps Script trong Google Sheet, dán file, Deploy → New deployment → Web app,
 *   Execute as: Me · Who has access: Anyone, rồi chép Web app URL vào config.js.
 */
const TEAM_CODE = '';            // để trống = ai có link cũng chấm được
const SHEET = 'ratings';
// Thứ tự cột cố định (khoá nội bộ). LABELS chỉ là tiêu đề hiển thị, sửa thoải mái.
const KEYS = ['rid', 'name', 'pid', 'e', 'd', 'parts', 'reasons', 'conf', 'note', 'sec', 'at', 'updated', 'cond', 'ms', 'h4g',
              'box', 'bsec', 'unsure'];
const LABELS = ['rid', 'name', 'pid', 'eligible', 'difficulty', 'parts', 'reasons', 'conf', 'note', 'sec', 'at', 'updated',
                'sweep_cond', 'viewed_multisweep', 'h4_group', 'cuboid_xyzwlhyaw', 'cuboid_sec', 'cuboid_unsure'];
const ELIG = ['ok', 'prior', 'no'];
const PARTS = ['len', 'wid', 'hei', 'yaw', 'ctr'];
const REASONS = ['LOW_PTS', 'SINGLE_FACE', 'OCCLUDED', 'FAR_RANGE', 'TRUNCATED', 'MERGED', 'NIGHT_RAIN',
                 'AMBIGUOUS_CLASS', 'TRACK_INCONSISTENT', 'GT_SUSPECT'];

function sheet_() {
  const ss = SpreadsheetApp.getActive();
  let s = ss.getSheetByName(SHEET);
  if (!s) {
    s = ss.insertSheet(SHEET);
    s.getRange(1, 1, 1000, KEYS.length).setNumberFormat('@');
    s.getRange(1, 1, 1, KEYS.length).setValues([LABELS]).setFontWeight('bold');
    s.setFrozenRows(1);
  } else if (s.getLastColumn() < KEYS.length) {           // Sheet từ bản v1: thêm tiêu đề cột mới
    const from = s.getLastColumn() + 1;
    s.getRange(1, from, 1, KEYS.length - from + 1).setValues([LABELS.slice(from - 1)]).setFontWeight('bold');
    s.getRange(2, from, Math.max(1, s.getMaxRows() - 1), KEYS.length - from + 1).setNumberFormat('@');
  }
  return s;
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function txt_(v, max) {                                    // chặn công thức (=, +, -, @)
  let t = String(v == null ? '' : v).replace(/[\r\n\t]+/g, ' ').slice(0, max);
  if (/^[=+\-@]/.test(t)) t = "'" + t;
  return t;
}

function list_(v, allowed) {
  return String(v || '').split('|').filter(x => allowed.indexOf(x) >= 0).join('|');
}

// box: 7 số hữu hạn, kích thước dương, toạ độ trong ±60 m; sai định dạng thì bỏ trống
function box_(v) {
  const a = String(v || '').split(',').map(Number);
  if (a.length !== 7 || !a.every(isFinite)) return '';
  if (a.slice(0, 3).some(x => Math.abs(x) > 60) || a.slice(3, 6).some(x => x <= 0 || x > 30) || Math.abs(a[6]) > 7) return '';
  return a.map(x => +x.toFixed(4)).join(',');
}

function doGet() {
  const s = sheet_();
  const n = s.getLastRow() - 1;
  const v = n > 0 ? s.getRange(2, 1, n, KEYS.length).getValues() : [];
  const rows = v.filter(r => r[0]).map(r => {
    const o = {};
    KEYS.forEach((k, i) => { o[k] = String(r[i] == null ? '' : r[i]).replace(/^'/, ''); });
    return o;
  });
  return json_({ ok: true, v: 3, rows: rows });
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
    const cond = Number(b.cond) === 10 ? '10' : '1';
    const row = [b.rid, name, b.pid, b.e, String(d), list_(b.parts, PARTS), list_(b.reasons, REASONS),
                 ['low', 'mid', 'high'].indexOf(b.conf) >= 0 ? b.conf : '', txt_(b.note, 1000),
                 String(Math.max(0, Math.min(36000, Math.round(Number(b.sec) || 0)))), txt_(b.at, 40),
                 new Date().toISOString(), cond, Number(b.ms) ? '1' : '0', ['A', 'B'].indexOf(b.h4g) >= 0 ? b.h4g : '',
                 box_(b.box), String(Math.max(0, Math.min(36000, Math.round(Number(b.bsec) || 0)))), Number(b.unsure) ? '1' : '0'];
    const s = sheet_();
    const n = s.getLastRow() - 1;
    const v = n > 0 ? s.getRange(2, 1, n, 3).getValues() : [];
    let at = -1;
    for (let i = 0; i < v.length; i++) if (v[i][0] === b.rid && v[i][2] === b.pid) { at = i + 2; break; }
    if (at > 0) s.getRange(at, 1, 1, row.length).setValues([row]);
    else s.getRange(s.getLastRow() + 1, 1, 1, row.length).setNumberFormat('@').setValues([row]);
    return json_({ ok: true });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}
