/**
 * Trang trại V2 — máy chủ dùng chung: NHIỀU TRẠI (QN1, QN2…), mỗi trại nuôi TỪNG LỨA MỘT.
 * © Toàn bộ bản quyền thuộc Mai Xuân Lâm.
 *
 * CÀI ĐẶT (một lần, tài khoản Google của trại):
 *   1) Tạo Google Sheet MỚI (trống) → Tiện ích mở rộng → Apps Script → dán TOÀN BỘ file này → Lưu.
 *   2) Chọn hàm capQuyen → Chạy → Cho phép.  3) Chọn hàm khoiTaoV2 → Chạy (tạo tab TRẠI, LỨA và CHÉP số liệu V1 sang làm QN1 – Lứa 1).
 *   4) Triển khai → Tùy chọn triển khai mới → Ứng dụng web (Thực thi: Tôi · Ai có quyền: Bất kỳ ai) → gửi địa chỉ /exec cho Claude.
 * TỰ CẬP NHẬT: từ đó chỉ cần tải Code.gs mới lên GitHub (cùng chỗ index.html). Máy chủ tự kiểm tra GitHub
 *   5 phút một lần; thấy SERVER_VERSION khác bản đang dán thì chạy bản trên GitHub. Muốn áp dụng ngay: chạy hàm napLaiNgay.
 * Tài khoản, mật khẩu, cài đặt nằm trong Script Properties – dán lại file này không mất gì.
 *
 * Google Sheet là nơi lưu dữ liệu chung. Script này:
 *  - Phát chính ứng dụng (file Index.html) tại địa chỉ /exec để cả nhóm cùng mở một đường dẫn.
 *  - Cho app ĐỌC số liệu từ tab (để mọi máy luôn thấy số mới nhất của nhau).
 *  - Cho app GHI số liệu vào tab:
 *      E = Chết/Loại | F = Trứng nguyên | G = Đỏ | H = Trứng vỡ | I = Huỷ | M = Ghi chú
 *    Không đụng tới các cột công thức (D, L...).
 *  - Lưu "Số gà đầu kỳ" dùng chung trong Script Properties.
 *  - Phân quyền (máy chủ kiểm tra từng yêu cầu):
 *      admin = xem + sửa/xóa mọi thứ;  viewer = chỉ xem;
 *      entry = gửi số liệu của bất kỳ ngày nào CHƯA được duyệt (không quá hôm nay) để admin duyệt; ngày đã ghi vào sổ thì không sửa được; chỉ thấy số liệu do chính mình nhập trong 7 ngày gần đây.
 *    Cột N ghi "Người nhập" để biết ai nhập từng ngày.
 *  - Hai tab XUẤT HÀNG và THU CHI: admin và viewer xem được, chỉ admin ghi; tài khoản nhập liệu bị từ chối.
 */

// 1) PHÂN QUYỀN — TÀI KHOẢN VÀ MẬT KHẨU QUẢN LÝ NGAY TRONG APP (Menu → Đăng nhập → "Quản lý tài khoản").
//    Danh sách tài khoản lưu trong Script Properties (khoá 'users', mật khẩu băm + bản đọc lại cho quản trị) nên dán lại Code.gs
//    KHÔNG làm mất tài khoản, KHÔNG phải nhập lại mật khẩu.
//    Lần chạy đầu tiên (chưa có danh sách): tự lấy các mã điền ở 4 khối dưới (bỏ qua mã mẫu "DOI-MA-...").
//    Nếu không có quản trị viên nào thì tạo sẵn tài khoản Quản trị với mật khẩu "admin" — đăng nhập rồi đổi ngay.
//    Sau lần đầu, 4 khối dưới KHÔNG còn tác dụng (để nguyên mã mẫu cũng được).
//    Vai trò: Quản trị (toàn quyền) · Quản lý (như quản trị, không xem nhật ký đăng nhập, không quản lý tài khoản)
//             · Chỉ xem · Nhập liệu (gửi số liệu chờ duyệt). Tên mỗi người không trùng nhau.
const ADMINS = {
  'DOI-MA-QUAN-TRI': 'Quản trị'
};
const MANAGERS = {
  'DOI-MA-QUAN-LY': 'Quản lý'
};
const VIEWERS = {
  'DOI-MA-XEM-1': 'Nhân viên 1',
  'DOI-MA-XEM-2': 'Nhân viên 2'
};
const ENTRIES = {
  'DOI-MA-NHAP-1': 'Nhập liệu 1'
};
const DEFAULT_PASS = 'admin';
const APP_URL = 'https://maixuanlam123-star.github.io/Trang-trai-V2/';
const SERVER_VERSION = '25/12/2026-zb';   // tăng mỗi lần sửa Code.gs – app hiện ở cuối menu để biết máy chủ đã nhận bản mới
const DEFAULT_FLOCK = 38950;   // Số gà đầu kỳ mặc định khi chưa ai lưu

const ROLE_KEYS = ['admin', 'mgr', 'viewer', 'entry'];
function passHash_(salt, pass) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + '|' + String(pass), Utilities.Charset.UTF_8));
}
// z39 (Liam 20/12: "Quản trị phải thấy được tất cả"): ngoài bản băm để đăng nhập, lưu thêm bản mật khẩu ĐỌC LẠI ĐƯỢC (u.pv)
// để quản trị xem trong Quản lý tài khoản. Mã hoá XOR với khoá ngẫu nhiên 'pvKey' trong Script Properties – chỉ chống nhìn lướt;
// ai mở được Script Properties vẫn giải được. Tài khoản cũ chưa có pv: tự điền ở lần đăng nhập bằng mật khẩu kế tiếp.
function pvKey_() { const p = PropertiesService.getScriptProperties(); let k = p.getProperty('pvKey'); if (!k) { k = Utilities.getUuid() + Utilities.getUuid(); p.setProperty('pvKey', k); } return k; }
function pvXor_(salt, str) { const k = pvKey_() + String(salt); let o = ''; for (let i = 0; i < str.length; i++) o += String.fromCharCode(str.charCodeAt(i) ^ k.charCodeAt(i % k.length)); return o; }
function pvEnc_(salt, pw) { const x = pvXor_(salt, encodeURIComponent(String(pw))); let h = ''; for (let i = 0; i < x.length; i++) h += ('0' + x.charCodeAt(i).toString(16)).slice(-2); return h; }
function pvDec_(u) { try { if (!u || !u.pv || !/^([0-9a-f]{2})+$/.test(u.pv)) return ''; let x = ''; for (let i = 0; i < u.pv.length; i += 2) x += String.fromCharCode(parseInt(u.pv.substr(i, 2), 16)); return decodeURIComponent(pvXor_(u.salt, x)); } catch (e) { return ''; } }
function pvSet_(u, pw) { u.pv = pvEnc_(u.salt, pw); }
function newSalt_() { return Utilities.getUuid().replace(/-/g, '').slice(0, 16); }
function userMake_(name, role, pass) { const salt = newSalt_(); return { id: newSalt_(), name: name, role: role, salt: salt, hash: passHash_(salt, pass), pv: pvEnc_(salt, pass), def: pass === DEFAULT_PASS ? 1 : 0 }; }
let usersMemo_ = null;
function usersLoad_() {
  if (usersMemo_) return usersMemo_;
  const p = PropertiesService.getScriptProperties();
  let list = null; const rawUsers = p.getProperty('users');
  try { list = JSON.parse(rawUsers || 'null'); } catch (e) { list = null; }
  // Danh sách tài khoản bị hỏng: KHÔNG tự tạo lại admin/admin (ai cũng biết mật khẩu này). Không ai đăng nhập được
  // cho tới khi chủ trại chạy hàm datLaiMatKhau trong Apps Script.
  if (rawUsers && rawUsers !== '[]' && !Array.isArray(list)) { usersMemo_ = []; return usersMemo_; }
  if (!Array.isArray(list) || !list.length) {   // lần đầu: lấy từ 4 khối mã trong code (bỏ mã mẫu), thiếu quản trị thì tạo admin/admin
    list = [];
    const seen = {};
    [[ADMINS, 'admin'], [MANAGERS, 'mgr'], [VIEWERS, 'viewer'], [ENTRIES, 'entry']].forEach(function (b) {
      Object.keys(b[0]).forEach(function (code) {
        const name = String(b[0][code] || '').trim();
        if (!code || /^DOI-MA-/i.test(code) || !name || seen[code]) return;
        seen[code] = 1; list.push(userMake_(name, b[1], code));
      });
    });
    if (!list.some(function (u) { return u.role === 'admin'; })) list.unshift(userMake_(list.some(function (u) { return u.name === 'Quản trị'; }) ? 'Quản trị viên' : 'Quản trị', 'admin', DEFAULT_PASS));
    p.setProperty('users', JSON.stringify(list));
  }
  usersMemo_ = list;
  return list;
}
function usersSave_(list) { usersMemo_ = list; PropertiesService.getScriptProperties().setProperty('users', JSON.stringify(list)); }
// ===== PHIÊN ĐĂNG NHẬP (A11) =====
// Đăng nhập bằng mật khẩu → máy chủ cấp MÃ PHIÊN ngẫu nhiên 's1.' + 64 ký tự; app chỉ lưu mã phiên, KHÔNG lưu mật khẩu.
// Lưu ở Script Properties khoá 'ss:<băm mã phiên>' (không lưu mã gốc): { u: id người, v: dấu mật khẩu, t: lúc tạo, a: lần dùng gần nhất, d: mã máy, n: tên máy }.
// Phiên hết hiệu lực khi: đổi mật khẩu / quản trị đặt lại mật khẩu / datLaiMatKhau (dấu mật khẩu đổi), xoá tài khoản,
// đăng xuất, "Đăng xuất các máy khác", hoặc không dùng quá SESS_DAYS ngày.
const SESS_PREFIX = 's1.', SESS_DAYS = 90, SESS_MAX = 300;
const whoOf_ = function (u) { return { role: u.role === 'mgr' ? 'admin' : u.role, mgr: u.role === 'mgr', name: u.name, id: u.id, def: !!u.def, farms: farmsOf_(u.farms) }; };
// V2: trại được xem của một tài khoản ('' = mọi trại; 'QN2' hoặc 'QN1,QN2' = chỉ các trại đó)
function farmsOf_(v) { const a = String(v || '').toUpperCase().split(/[^A-Z0-9_-]+/).filter(Boolean); return a.length ? a : null; }
function farmOk_(who, code) { return !who || !who.farms || who.farms.indexOf(code) >= 0; }
function sessKey_(sid) { return 'ss:' + Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(sid), Utilities.Charset.UTF_8)).replace(/[^A-Za-z0-9]/g, '').slice(0, 32); }
function sessMark_(u) { return String(u.salt || '').slice(0, 8) + (u.def ? 'd' : ''); }
function sessNew_(u, body) {
  const sid = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').toLowerCase(), now = Date.now(), p = PropertiesService.getScriptProperties();
  const rec = { u: u.id, v: sessMark_(u), t: now, a: now, d: cleanText_(body && body.did, 16), n: cleanText_(body && body.dev, 40) };
  p.setProperty(sessKey_(sid), JSON.stringify(rec));
  return SESS_PREFIX + sid;
}
// xoá phiên: hết hạn / không còn hợp lệ (who = null), hoặc mọi phiên của một người trừ phiên keepKey
function sessPurge_(uid, keepKey) {
  const p = PropertiesService.getScriptProperties(), all = p.getProperties(), users = usersLoad_(), now = Date.now(), keys = Object.keys(all).filter(function (k) { return k.indexOf('ss:') === 0; });
  let n = 0;
  keys.sort(function (a, b) { return (JSON.parse(all[a] || '{}').a || 0) - (JSON.parse(all[b] || '{}').a || 0); });
  keys.forEach(function (k, i) {
    let r = null; try { r = JSON.parse(all[k]); } catch (e) { r = null; }
    const u = r && users.find(function (x) { return x.id === r.u; });
    const dead = !r || !u || sessMark_(u) !== r.v || now - (r.a || 0) > SESS_DAYS * 864e5 || keys.length - i > SESS_MAX;
    if (dead || (uid && r.u === uid && k !== keepKey)) { p.deleteProperty(k); try { CacheService.getScriptCache().remove(k); } catch (e) { /* bỏ qua */ } n++; }
  });
  return n;
}
function sessWho_(token) {
  const sid = String(token).slice(SESS_PREFIX.length);
  if (!/^[0-9a-f]{64}$/.test(sid)) return null;
  const k = sessKey_(sid), p = PropertiesService.getScriptProperties();
  let c = null; try { c = CacheService.getScriptCache(); } catch (e) { c = null; }   // không có bộ nhớ đệm thì đọc thẳng Script Properties
  let raw = null, hot = false; try { raw = c && c.get(k); } catch (e) { raw = null; }
  if (raw) hot = true; else raw = p.getProperty(k);
  if (!raw) return null;
  let r = null; try { r = JSON.parse(raw); } catch (e) { return null; }
  const u = usersLoad_().find(function (x) { return x.id === r.u; }), now = Date.now();
  if (!u || sessMark_(u) !== r.v || now - (r.a || 0) > SESS_DAYS * 864e5) { p.deleteProperty(k); try { if (c) c.remove(k); } catch (e) { /* bỏ qua */ } return null; }
  if (now - (r.a || 0) > 864e5) { r.a = now; raw = JSON.stringify(r); p.setProperty(k, raw); hot = false; }   // ghi "lần dùng gần nhất" tối đa 1 lần/ngày
  try { if (c && !hot) c.put(k, raw, 600); } catch (e) { /* bỏ qua */ }
  const w = whoOf_(u); w.sess = k; return w;
}
function roleOf_(token) {
  const t = String(token || '');
  if (!t) return null;
  if (t.indexOf(SESS_PREFIX) === 0) return sessWho_(t);   // mã phiên: không thử như mật khẩu
  const list = usersLoad_();
  const who = whoOf_;
  for (let i = 0; i < list.length; i++) {
    const u = list[i];
    if (u.hash === passHash_(u.salt, t)) { if (!u.pv) pvFill_(u.id, t); return who(u); }
  }
  // Mật khẩu tạo trên iPad/iPhone trước bản 10/12: bàn phím tự viết HOA chữ đầu hoặc thêm DẤU CÁCH cuối khi lưu,
  // còn lúc đăng nhập thì không → không khớp. Thử thêm các dạng đó (chỉ khi gõ đúng y hệt không khớp tài khoản nào).
  const cap = t.charAt(0).toUpperCase() + t.slice(1), variants = [t + ' ', cap, cap + ' ', ' ' + t].filter(function (x, k, a) { return x !== t && a.indexOf(x) === k; });
  for (let i = 0; i < list.length; i++) {
    const u = list[i];
    for (let k = 0; k < variants.length; k++) {
      if (u.hash === passHash_(u.salt, variants[k])) {
        return who(u);
      }
    }
  }
  return null;
}
// tài khoản cũ chưa có bản đọc lại được: điền khi người đó đăng nhập đúng mật khẩu (đọc lại danh sách trong khoá, bận thì bỏ qua)
function pvFill_(id, pw) {
  const lk = LockService.getScriptLock(), had = lk.hasLock(); if (!had && !lk.tryLock(3000)) return;
  try { usersMemo_ = null; const list = usersLoad_(), u = list.find(function (x) { return x.id === id; }); if (u && !u.pv && u.hash === passHash_(u.salt, pw)) { pvSet_(u, pw); usersSave_(list); } }
  catch (e) { /* bỏ qua – lần sau điền */ } finally { if (!had) lk.releaseLock(); }
}
// Quản lý tài khoản (chỉ Quản trị, không phải Quản lý) + tự đổi mật khẩu (mọi người)
function usersAct_(who, action, body) {
  const list = usersLoad_().slice(), clean = function (v) { return cleanText_(v, 40); };
  const passOk = function (pw) { pw = String(pw || ''); if (pw.length < 6) return 'mật khẩu phải có ít nhất 6 ký tự.'; if (pw.length > 64) return 'mật khẩu quá dài.'; return ''; };
  const used = function (pw, exceptId) { return list.some(function (u) { return u.id !== exceptId && u.hash === passHash_(u.salt, pw); }); };
  const view = function (l) { return (l || list).map(function (u) { return { id: u.id, name: u.name, role: u.role, farms: u.farms || '', def: !!u.def, me: u.id === who.id, pw: pvDec_(u) }; }); };   // pw chỉ trả cho quản trị (usersList/userSave/userDel đều chặn người khác ở trên)
  if (action === 'passChange') {
    const me = list.find(function (u) { return u.id === who.id; }), pw = String(body.pass || '').trim();
    if (!me) return reject_('không thấy tài khoản.');
    const e = passOk(pw); if (e) return reject_(e);
    if (pw === DEFAULT_PASS) return reject_('hãy chọn mật khẩu khác "' + DEFAULT_PASS + '".');
    if (used(pw, me.id)) { failAdd_(body); return reject_('mật khẩu này không dùng được, hãy chọn mật khẩu khác.'); }
    me.salt = newSalt_(); me.hash = passHash_(me.salt, pw); pvSet_(me, pw); me.def = 0; usersSave_(list);
    return out_({ ok: true, sess: sessNew_(me, body) });   // mọi phiên cũ của người này hết hiệu lực (dấu mật khẩu đổi); máy đang dùng nhận phiên mới
  }
  if (who.role !== 'admin' || who.mgr || who.farms) return out_({ ok: false, error: 'Chỉ quản trị viên (xem được mọi trại) mới quản lý được tài khoản.' });
  if (action === 'usersList') return out_({ ok: true, users: view() });
  if (action === 'userSave') {
    const u = body.user || {}, name = clean(u.name), role = ROLE_KEYS.indexOf(u.role) >= 0 ? u.role : '', pw = String(u.pass || '').trim();
    if (!name) return reject_('chưa nhập tên.');
    if (!role) return reject_('vai trò không hợp lệ.');
    const cur = u.id ? list.find(function (x) { return x.id === u.id; }) : null;
    if (u.id && !cur) return reject_('không thấy tài khoản (có thể đã bị xoá).');
    if (list.some(function (x) { return x !== cur && x.name.toLowerCase() === name.toLowerCase(); })) return reject_('tên "' + name + '" đã có, mỗi người một tên riêng.');
    if (!cur && !pw) return reject_('chưa nhập mật khẩu cho tài khoản mới.');
    if (pw) { const e = passOk(pw); if (e) return reject_(e); if (used(pw, cur ? cur.id : '')) return reject_('mật khẩu này trùng với tài khoản khác, hãy chọn mật khẩu khác.'); }
    if (cur && cur.role === 'admin' && role !== 'admin' && list.filter(function (x) { return x.role === 'admin'; }).length < 2) return reject_('phải còn ít nhất một quản trị viên.');
    const farms = (farmsOf_(u.farms) || []).join(',');
    if (cur && cur.id === who.id && farms) return reject_('không tự giới hạn trại của chính mình.');
    if (cur) { cur.name = name; cur.role = role; cur.farms = farms; if (pw) { cur.salt = newSalt_(); cur.hash = passHash_(cur.salt, pw); pvSet_(cur, pw); cur.def = pw === DEFAULT_PASS ? 1 : 0; } }
    else { const nu = userMake_(name, role, pw); nu.farms = farms; list.push(nu); }
    usersSave_(list);
    const res = { ok: true, users: view() };
    if (cur && pw && cur.id === who.id) res.sess = sessNew_(cur, body);   // tự đặt mật khẩu mới cho chính mình: phiên cũ hết, nhận phiên mới
    return out_(res);
  }
  if (action === 'userDel') {
    const cur = list.find(function (x) { return x.id === String(body.id || ''); });
    if (!cur) return reject_('không thấy tài khoản.');
    if (cur.id === who.id) return reject_('không xoá được chính tài khoản đang đăng nhập.');
    if (cur.role === 'admin' && list.filter(function (x) { return x.role === 'admin'; }).length < 2) return reject_('phải còn ít nhất một quản trị viên.');
    usersSave_(list.filter(function (x) { return x !== cur; }));
    try { sessPurge_(cur.id, ''); } catch (e) { /* phiên của người bị xoá vẫn tự hết vì không còn tài khoản */ }
    return out_({ ok: true, users: view(list.filter(function (x) { return x !== cur; })) });
  }
  return reject_('thao tác không hợp lệ.');
}

// 2) Tên tab và vị trí cột.
let SHEET_NAME = 'TRANG TRẠI Q.NINH-QB';   // V2: đổi theo trại đang chọn (farmSet_)
const FIRST_ROW = 3;
const COL = { date: 1, deaths: 5, white: 6, red: 7, broken: 8, huy: 9, notes: 13, by: 14 };
const TZ_VN = 'Asia/Ho_Chi_Minh';

// ===== Bộ nhớ đệm (CacheService) =====
// Đọc Google Sheet rất chậm (vài giây), nên kết quả đọc được nhớ lại ~45 giây và dùng chung cho mọi người.
// Mỗi lần ai đó GHI (qua app) thì đổi "đời" bộ nhớ đệm -> mọi người thấy số mới ngay.
// Nếu bạn sửa thẳng trong Google Sheet, app sẽ thấy sau tối đa ~45 giây.
const CACHE_SECONDS = 21600;   // 6 giờ (tối đa của Google). An toàn vì mọi lần ghi (qua app, hoặc sửa tay trong Sheet → onEdit) đều đổi "đời" (gen) nên dữ liệu cũ không bao giờ được dùng lại. Trước 10/12-d là 10 phút → mở app sau 10 phút luôn phải dựng lại sổ Trang trại (3–4 giây).
// "Đời" dữ liệu TÁCH THEO NHÓM (A15–A17): F = sổ Trang trại (+ hàng chờ duyệt), S = Xuất hàng / Thu chi, L = Xét nghiệm.
// Ghi vào nhóm nào chỉ đổi đời nhóm đó → các máy chỉ tải lại đúng phần đã đổi. Khoá 'gen' (chung) vẫn giữ: bản Code.gs cũ
// đang dán trong Apps Script có onEdit chỉ đổi 'gen' → mọi nhóm đều ghép 'gen' vào nên sửa tay trong Sheet vẫn làm mới tất cả.
const GEN_KEYS = { F: 'genF', S: 'genS', L: 'genL' };
function genRead_() {
  try {
    const c = CacheService.getScriptCache(), sfx = '@' + FARM_, ks = ['gen', 'genF', 'genS', 'genL'], got = c.getAll(ks.map(function (k) { return k + sfx; }).concat(V1S_DUE)) || {}, m = {}, put = {}, mk = function () { return String(Date.now()) + Math.floor(Math.random() * 1000); };
    ks.forEach(function (k) { m[k] = got[k + sfx]; if (!m[k]) { m[k] = mk(); put[k + sfx] = m[k]; } });
    if (Object.keys(put).length) c.putAll(put, 21600);
    try { m.due = got[V1S_DUE] ? JSON.parse(got[V1S_DUE]) : null; } catch (e) { m.due = null; }   // việc chép sang V1 đang chờ (đọc chung một lệnh)
    return m;
  } catch (e) { return { gen: '0', genF: '0', genS: '0', genL: '0' }; }
}
// đời hiện tại của cả ba nhóm trong một lần đọc bộ đệm (gửi kèm 'list' để app biết ngay Xuất hàng / Thu chi / Xét nghiệm có đổi không)
function gens_() { const m = genRead_(); return { gs: m.gen + '.' + m.genF + '.' + m.genS, gb: m.gen + '.' + m.genL }; }
// đời của từng nhóm: F = gen.genF; S = gen.genF.genS (số trứng Xuất hàng lấy từ sổ Trang trại); L = gen.genL; '' = cả ba (cho app cũ)
function cacheGen_(kind) {
  const m = genRead_();
  if (kind === 'F') return m.gen + '.' + m.genF;
  if (kind === 'S') return m.gen + '.' + m.genF + '.' + m.genS;
  if (kind === 'L') return m.gen + '.' + m.genL;
  return m.gen + '.' + m.genF + '.' + m.genS + '.' + m.genL;
}
function bumpGen_(kinds) {   // không truyền nhóm = đổi tất cả
  try {
    const v = String(Date.now()) + Math.floor(Math.random() * 1000), put = {};
    if (!kinds || !kinds.length) put['gen@' + FARM_] = v; else kinds.forEach(function (k) { if (GEN_KEYS[k]) put[GEN_KEYS[k] + '@' + FARM_] = v; });
    CacheService.getScriptCache().putAll(put, 21600);
  } catch (e) { /* bỏ qua */ }
}
// Ai đó sửa thẳng trong Google Sheet -> đổi đời nhóm tương ứng ngay để app thấy số mới (Google tự gọi hàm này mỗi lần sửa ô bằng tay)
function onEdit(e) {
  let n = ''; try { n = e && e.range ? e.range.getSheet().getName() : ''; } catch (err) { n = ''; }
  if (n === SHEET_FARMS || n === SHEET_LUA) { try { PropertiesService.getScriptProperties().deleteProperty('catalog'); } catch (err) { /* bỏ qua */ } return; }
  const f = catRead_().farms.filter(function (x) { return [x.tabs.d, x.tabs.s, x.tabs.f, x.tabs.l].indexOf(n) >= 0; })[0];
  farmSet_(f ? f.code : '');   // tab không thuộc trại nào: trại mặc định, đổi mọi nhóm (như V1)
  bumpGen_(n === SHEET_NAME ? ['F'] : (n === SHEET_SALES || n === SHEET_FIN) ? ['S'] : n === SHEET_LAB ? ['L'] : null);
}
// Khoá có kèm số bản máy chủ: đổi Code.gs thì không dùng lại kết quả do bản cũ dựng (trước đây có thể tới 6 giờ)
function cacheGet_(name, gen) {
  try {
    const c = CacheService.getScriptCache(), k = SERVER_VERSION + '|' + FARM_ + '|' + name + gen, n = Number(c.get(k + '#n'));
    if (!n) return null;
    const keys = []; for (let i = 0; i < n; i++) keys.push(k + '#' + i);
    const m = c.getAll(keys); let text = '';
    for (let i = 0; i < n; i++) { const part = m[k + '#' + i]; if (part === undefined || part === null) return null; text += part; }
    return JSON.parse(text);
  } catch (e) { return null; }
}
function cachePut_(name, gen, obj, ttl) {
  try {
    const text = JSON.stringify(obj), k = SERVER_VERSION + '|' + FARM_ + '|' + name + gen, put = {}, size = 30000; let n = 0;
    for (let i = 0; i < text.length; i += size) put[k + '#' + (n++)] = text.slice(i, i + size);
    put[k + '#n'] = String(n);
    CacheService.getScriptCache().putAll(put, ttl || CACHE_SECONDS);
  } catch (e) { /* quá lớn hoặc lỗi: bỏ qua, lần sau đọc lại Sheet */ }
}
// Khối số liệu tab trứng (ngày + cột E..N) đọc từ Sheet hoặc từ bộ nhớ đệm
function listRaw_(ss, sheet, fresh) {
  const gen = cacheGen_('F'), hit = fresh ? null : cacheGet_('listRaw', gen);
  if (hit) return hit;
  // MỘT lần đọc cột A..N (trước đây 3 lần: giá trị A, chữ hiển thị A, khối E..N) – mỗi lần đọc Google Sheet mất vài trăm ms tới vài giây
  const count = Math.max(0, sheet.getLastRow() - FIRST_ROW + 1);
  const all = count ? sheet.getRange(FIRST_ROW, 1, count, COL.by).getValues() : [];
  const colA = all.map(function (r) { return r[0]; });
  const needDisp = colA.some(function (v) { return !(v instanceof Date) && typeof v !== 'number' && v !== '' && v !== null; });
  const disp = needDisp ? sheet.getRange(FIRST_ROW, 1, count, 1).getDisplayValues() : null;
  const tz = pickTz_(ss, colA);
  const keys = colA.map(function (v, i) { return keyOf_(v, disp ? disp[i][0] : '', tz); });
  const block = all.map(function (r) { return r.slice(COL.deaths - 1, COL.by); });
  const raw = { count: count, keys: keys, block: block, at: Date.now() };
  cachePut_('listRaw', gen, raw);
  cachePut_('listRawLast', '', raw);   // bản gần nhất (6 giờ): trả ngay khi máy chủ đang bận, hoặc cho máy mới đăng nhập xem tạm
  snapPut_('list', raw);
  return raw;
}
// Bộ đệm của Google chỉ giữ tối đa 6 giờ. Bản chụp (nén gzip) để trong Script Properties, chụp lại nhiều nhất 30 phút một lần, chỉ dùng cho màn hình
// đầu tiên sau khi đăng nhập lúc bộ đệm trống (app ghi rõ giờ của số liệu rồi tải số mới ngay) – không bao giờ dùng để ghi sổ.
function snapPut_(name, obj) {
  try {
    const c = CacheService.getScriptCache(), k = 'snap:' + name + '@' + FARM_; if (c.get(k)) return;
    const t = Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(JSON.stringify(obj), 'text/plain')).getBytes()), p = PropertiesService.getScriptProperties(), put = {}, size = 8000;
    if (t.length > 60000) return;   // quá lớn: bỏ, chỗ lưu chung chỉ có 500 KB
    const old = Number(p.getProperty(k + '#n')) || 0; let n = 0; for (let i = 0; i < t.length; i += size) put[k + '#' + (n++)] = t.slice(i, i + size);
    put[k + '#n'] = String(n); p.setProperties(put, false); for (let i = n; i < old; i++) p.deleteProperty(k + '#' + i);
    c.put(k, '1', 1800);
  } catch (e) { /* không chụp được thì máy đầu tiên chờ như trước */ }
}
function snapGet_(name) {
  try {
    const p = PropertiesService.getScriptProperties(), k = 'snap:' + name + '@' + FARM_, n = Number(p.getProperty(k + '#n')) || 0; if (!n) return null;
    let t = ''; for (let i = 0; i < n; i++) t += p.getProperty(k + '#' + i) || '';
    return JSON.parse(Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(t), 'application/x-gzip')).getDataAsString('UTF-8'));
  } catch (e) { return null; }   // đang được ghi dở hoặc hỏng: coi như không có
}
// Câu trả lời của 'list' dựng từ khối số liệu (bộ đệm hoặc vừa đọc Sheet) – KHÔNG mở Google Sheet.
// Phiếu chờ duyệt, số gà đầu kỳ, ngưỡng cảnh báo luôn đọc mới, nên người nhập gửi phiếu không làm hỏng bộ đệm của cả sổ.
function listMake_(who, raw, gen, stale) {
  const props = PropertiesService.getScriptProperties(), keys = raw.keys, block = raw.block || [], records = [], today = todayVn_(), from = addDays_(today, -6);
  block.forEach(function (r, i) {
    const key = keys[i], white = r[COL.white - COL.deaths];
    if (!key || white === '' || white === null || !isFinite(Number(white))) return;   // chưa nhập số liệu ngày này
    // Người nhập liệu chỉ thấy số liệu do chính mình nhập trong 7 ngày gần đây (tính cả hôm nay)
    if (who.role === 'entry' && (String(r[COL.by - COL.deaths] || '') !== who.name || key < from || key > today)) return;
    records.push({
      date: key,
      deaths: num_(r[0]),
      whiteEggs: num_(white),
      redEggs: num_(r[COL.red - COL.deaths]),
      brokenEggs: num_(r[COL.broken - COL.deaths]),
      huyEggs: num_(r[COL.huy - COL.deaths]),
      notes: String(r[COL.notes - COL.deaths] || '')
    });
  });
  const ver = props.getProperty(fk_('subsVer')) || '0';   // đọc TRƯỚC danh sách phiếu: có phiếu chen vào giữa thì lần hỏi sau app vẫn thấy số khác
  const subsAll = who.role === 'viewer' ? {} : loadSubs_(props), subs = [];
  Object.keys(subsAll).sort().forEach(function (d) {
    const s = subsAll[d];
    if (who.role === 'entry' && s.by !== who.name) return;
    const idx = keys.indexOf(d), cur = idx >= 0 ? block[idx] : null;
    const had = cur && cur[COL.white - COL.deaths] !== '' && cur[COL.white - COL.deaths] !== null;
    subs.push(Object.assign({ had: !!had, old: had ? { whiteEggs: num_(cur[COL.white - COL.deaths]), redEggs: num_(cur[COL.red - COL.deaths]), brokenEggs: num_(cur[COL.broken - COL.deaths]), deaths: num_(cur[0]) } : null }, subOut_(d, s)));
  });
  const o = { ok: true };
  if (who.role !== 'entry') o.farm = FARM_;
  Object.assign(o, { role: who.role, name: who.name, uid: who.id || '', today: today, records: records });
  if (who.role === 'entry') Object.assign(o, { locked: lockedFrom_(raw, block), submissions: subs, subsVer: ver });
  else {
    const flock = props.getProperty(fk_('initialFlock'));
    let alerts = null; try { alerts = JSON.parse(props.getProperty(fk_('alerts')) || 'null'); } catch (err) { alerts = null; }
    Object.assign(o, { submissions: subs, subsVer: ver, initialFlock: flock === null ? DEFAULT_FLOCK : Number(flock), alerts: alerts });
  }
  Object.assign(o, { serverTime: new Date().toISOString(), srv: SERVER_VERSION });
  if (stale) { o.stale = 1; o.at = raw.at || 0; return o; }
  o.gen = gen;   // cả tài khoản nhập liệu: trước đây thiếu nên máy nhập liệu tải lại cả sổ mỗi 20 giây
  if (who.role !== 'entry') Object.assign(o, gens_(), { cat: catPublic_() });
  return o;
}
function subOut_(d, s) { return { date: d, by: s.by, at: s.at, deaths: num_(s.deaths), whiteEggs: num_(s.whiteEggs), redEggs: num_(s.redEggs), brokenEggs: num_(s.brokenEggs), notes: String(s.notes || '') }; }
// Số liệu gửi kèm câu trả lời đăng nhập (chỉ lấy trong bộ đệm, không mở Sheet): máy mới thấy số ngay, khỏi gọi thêm hai lượt.
// Bản đúng đời thì dùng luôn; chỉ còn bản gần nhất thì đánh dấu stale để app hiện tạm rồi tự tải bản mới.
function loginData_(who) {
  const o = {};
  try {
    const g = cacheGen_('F'); let raw = cacheGet_('listRaw', g), old = false;
    if (!raw) { raw = cacheGet_('listRawLast', '') || snapGet_('list'); old = true; }
    if (raw) { o.list = listMake_(who, raw, g, old); delete o.list.cat; }
    if (who.role !== 'entry') { const f = finHit_(who, true); if (f) o.fin = f; }
  } catch (e) { /* không có thì app tự tải như trước */ }
  return o;
}

function todayVn_() { return Utilities.formatDate(new Date(), TZ_VN, 'yyyy-MM-dd'); }
function addDays_(iso, n) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return Utilities.formatDate(d, 'UTC', 'yyyy-MM-dd');
}
function loadSubs_(props) {
  try { const s = JSON.parse(props.getProperty(fk_('submissions')) || '{}'); return s && typeof s === 'object' ? s : {}; } catch (err) { return {}; }
}
// Các ngày ĐÃ có số liệu trong sổ (đã được duyệt / quản trị viên đã nhập): tài khoản nhập liệu không được sửa nữa.
// Lưu trong Script Properties 'lockedDates' để đường nhanh không phải mở Sheet; làm mới mỗi lần 'list', cập nhật khi duyệt.
function lockedFrom_(dates, block) {
  const out = [];
  block.forEach(function (r, i) {
    const key = dates.keys[i], white = r[COL.white - COL.deaths];
    if (key && white !== '' && white !== null && isFinite(Number(white))) out.push(key);
  });
  return out;
}
// Lưu gọn theo tháng: { '2026-12': <31 bit, bit 0 = ngày 1> } – mỗi khoá Script Properties chỉ chứa được 9 KB; danh sách ngày đầy đủ chạm trần sau ~690 ngày.
function lockedPack_(list) {
  const m = {};
  list.forEach(function (d) { const k = d.slice(0, 7); m[k] = ((m[k] || 0) | (1 << (Number(d.slice(8, 10)) - 1))) >>> 0; });
  return JSON.stringify(m);
}
function lockedUnpack_(raw) {
  const v = JSON.parse(raw), out = [];
  if (Array.isArray(v)) return v;   // dạng cũ (danh sách ngày)
  Object.keys(v || {}).sort().forEach(function (k) { for (let i = 0; i < 31; i++) if (v[k] & (1 << i)) out.push(k + '-' + ('0' + (i + 1)).slice(-2)); });
  return out;
}
// Chỉ là bản nhớ để khỏi mở Sheet: không lưu được thì xoá đi (lần sau đọc lại từ Sheet), KHÔNG làm hỏng thao tác đang chạy
function saveLocked_(props, list) {
  const k = fk_('lockedDates'), t = lockedPack_(list);
  try { if (props.getProperty(k) !== t) props.setProperty(k, t); } catch (e) { try { props.deleteProperty(k); } catch (e2) { /* bỏ qua */ } }
}
function loadLocked_(props) {
  const raw = props.getProperty(fk_('lockedDates'));
  if (raw === null) {
    const hit = cacheGet_('listRaw', cacheGen_('F'));   // sổ Trang trại đang có sẵn trong bộ nhớ đệm: khỏi mở Sheet, người nhập gửi phiếu nhanh hơn
    if (hit) { const l0 = lockedFrom_(hit, hit.block); saveLocked_(props, l0); return l0; }
    const ss = SpreadsheetApp.getActiveSpreadsheet(), sheet = ss.getSheetByName(SHEET_NAME);
    if (!sheet) return [];
    const dates = readDates_(ss, sheet);
    const block = dates.count ? sheet.getRange(FIRST_ROW, COL.deaths, dates.count, COL.by - COL.deaths + 1).getValues() : [];
    const list = lockedFrom_(dates, block);
    saveLocked_(props, list);
    return list;
  }
  try { return lockedUnpack_(raw); } catch (err) { return []; }
}
function saveSubs_(props, subs) { props.setProperty(fk_('submissions'), JSON.stringify(subs)); props.setProperty(fk_('subsVer'), String((Number(props.getProperty(fk_('subsVer'))) || 0) + 1)); }
// Kiểm tra số liệu nhập liệu gửi lên; trả về chuỗi lỗi hoặc ''. prevFlock = số gà còn ở dòng ngay trên (cột D), NaN nếu không có
function checkEntry_(prevFlock, r) {
  const v = [r.whiteEggs, r.redEggs, r.brokenEggs, r.deaths].map(Number);
  if (v.some(function (x) { return !isFinite(x) || x < 0 || x > 1000000; })) return 'số liệu không hợp lệ.';
  if (isFinite(prevFlock) && v[3] > prevFlock) return 'số gà chết lớn hơn số gà hiện có (' + prevFlock + ').';
  return '';
}
// Ghi một bản nhập liệu đã được duyệt vào sổ: chỉ Chết / Trứng nguyên / Đỏ / Vỡ + ghi chú + người nhập (giữ cột Huỷ).
// head = dòng tiêu đề đã đọc sẵn; trả về các ô vừa ghi để cập nhật bản nhớ
function writeEntryRow_(sheet, row, r, by, head) {
  if (!String(head[COL.by - 1] || '').trim()) sheet.getRange(2, COL.by).setValue('Người nhập');
  if (!String(head[COL.notes - 1] || '').trim()) sheet.getRange(2, COL.notes).setValue('Ghi chú');
  const v = [Math.floor(Number(r.deaths)), Math.floor(Number(r.whiteEggs)), Math.floor(Number(r.redEggs)) || '', Math.floor(Number(r.brokenEggs)) || ''], note = String(r.notes || '').slice(0, 240);
  sheet.getRange(row, COL.deaths, 1, 4).setValues([v]);
  sheet.getRange(row, COL.notes, 1, 2).setValues([[lit_(note), lit_(by)]]);   // cột Ghi chú và Người nhập nằm cạnh nhau
  SpreadsheetApp.flush();
  return { v: v, note: note, by: by };
}
// Hai máy cùng sửa một ngày: app gửi kèm `base` = (các) bản số người dùng đã thấy lúc bắt đầu sửa (null = lúc đó ngày còn trống).
// Sổ đang có số khác hẳn → KHÔNG ghi, trả số đang có để app hỏi người dùng. App cũ không gửi `base` → ghi như trước.
function dayLech_(base, cur, next) {
  if (!Array.isArray(base)) return false;
  const k = function (x) { return x ? [x.whiteEggs, x.redEggs, x.brokenEggs, x.huyEggs, x.deaths].map(num_).join('|') + '|' + String(x.notes || '').slice(0, 240).trim() : ''; };
  const c = k(cur);
  return c !== k(next) && !base.some(function (b) { return k(b) === c; });
}
function dayCur_(r) {   // r = các ô từ cột Chết trở đi; chưa nhập trứng trắng = ngày còn trống (giống 'list')
  const o = function (c) { return r[c - COL.deaths]; };
  if (o(COL.white) === '' || o(COL.white) === null || !isFinite(Number(o(COL.white)))) return null;
  return { whiteEggs: num_(o(COL.white)), redEggs: num_(o(COL.red)), brokenEggs: num_(o(COL.broken)), huyEggs: num_(o(COL.huy)), deaths: num_(o(COL.deaths)), notes: String(o(COL.notes) || '') };
}

function reject_(message) { return out_({ ok: false, error: 'Không được lưu: ' + message }); }

function out_(obj) {
  if (obj && typeof obj === 'object' && obj.farm === undefined && FARM_) obj.farm = FARM_;   // trả mã trại thực tế đã dùng – app đối chiếu với trại đã gửi
  if (V1BG_ && obj && obj.ok) obj.v1 = 1;   // app thấy cờ này thì gọi v1Push ở nền (xem v1sPush_)
  if (obj && typeof obj === 'object' && obj.ms === undefined && T0_) obj.ms = Date.now() - T0_;   // máy chủ xử lý mất bao lâu (để đo tốc độ, không ảnh hưởng số liệu)
  lastOut_ = obj;
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// Mở địa chỉ /exec trên trình duyệt -> hiện ứng dụng. Có ?token=... -> kiểm tra kết nối.
function doGetTrong_(e) {
  const params = (e && e.parameter) || {};
  if (params.token !== undefined) return handle_(params.token, { action: 'ping' });
  let page;
  try { page = HtmlService.createHtmlOutputFromFile('Index').getContent(); }
  catch (err) { return HtmlService.createHtmlOutput('<meta http-equiv="refresh" content="0;url=' + APP_URL + '"><a href="' + APP_URL + '">Mở Quản lý trại gà</a>'); }   // máy chủ không chứa trang: chuyển sang GitHub Pages
  const html = page
    .replace("const DEFAULT_SYNC_URL = '';", "const DEFAULT_SYNC_URL = '" + ScriptApp.getService().getUrl() + "';");
  return HtmlService.createHtmlOutput(html)
    .setTitle('Quản lý trại gà')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function doPostTrong_(e) {
  let body;
  const raw = e && e.postData ? String(e.postData.contents || '') : '';
  if (!raw || raw.length > 40e6) return out_({ ok: false, error: 'Dữ liệu gửi lên không hợp lệ' });
  try {
    body = JSON.parse(raw);
  } catch (err) {
    return out_({ ok: false, error: 'Dữ liệu gửi lên không hợp lệ' });
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return out_({ ok: false, error: 'Dữ liệu gửi lên không hợp lệ' });
  if (body.action !== undefined && (typeof body.action !== 'string' || !/^[A-Za-z][A-Za-z0-9]{1,19}$/.test(body.action))) return out_({ ok: false, error: 'Thao tác không hợp lệ' });
  return handle_(typeof body.token === 'string' ? body.token : '', body);
}

function num_(v) {
  const n = Math.floor(Number(v));
  return isFinite(n) && n > 0 ? n : 0;
}

function pad_(n) { return (n < 10 ? '0' : '') + n; }

// Chọn múi giờ mà ô ngày hiển thị đúng 00:00 (tránh lệch ngày do khác múi giờ giữa Sheet và script).
function pickTz_(ss, dateValues) {
  const sample = dateValues.filter(function (v) { return v instanceof Date; })[0];
  const candidates = [ss.getSpreadsheetTimeZone(), Session.getScriptTimeZone(), 'Asia/Ho_Chi_Minh', 'UTC'];
  if (!sample) return candidates[0];
  for (let i = 0; i < candidates.length; i++) {
    if (Utilities.formatDate(sample, candidates[i], 'HH:mm') === '00:00') return candidates[i];
  }
  return candidates[0];
}

// Chuyển giá trị ô ở cột A thành 'yyyy-MM-dd' (nhận ô ngày thật, số seri, hoặc chữ dd/mm/yyyy).
function keyOf_(value, display, tz) {
  if (value instanceof Date) return Utilities.formatDate(value, tz, 'yyyy-MM-dd');
  if (typeof value === 'number' && value > 30000 && value < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(value) * 86400000);
    return d.getUTCFullYear() + '-' + pad_(d.getUTCMonth() + 1) + '-' + pad_(d.getUTCDate());
  }
  const text = String(display || value || '').trim();
  let m = text.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})/);
  if (m) return m[3] + '-' + pad_(Number(m[2])) + '-' + pad_(Number(m[1]));
  m = text.match(/^(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/);
  if (m) return m[1] + '-' + pad_(Number(m[2])) + '-' + pad_(Number(m[3]));
  return null;
}

function readDates_(ss, sheet) {
  const count = Math.max(0, sheet.getLastRow() - FIRST_ROW + 1);
  const range = count ? sheet.getRange(FIRST_ROW, COL.date, count, 1) : null;
  const values = range ? range.getValues() : [];
  return datesOf_(ss, sheet, values);
}
// Ngày của từng dòng từ giá trị cột A đã đọc. Chữ hiển thị chỉ đọc thêm khi có ô không phải ngày / số (ít gặp) → thường bớt được một lần đọc Sheet.
function datesOf_(ss, sheet, values) {
  const count = values.length;
  const needDisp = values.some(function (r) { return !(r[0] instanceof Date) && typeof r[0] !== 'number' && r[0] !== '' && r[0] !== null; });
  const displays = needDisp ? sheet.getRange(FIRST_ROW, COL.date, count, 1).getDisplayValues() : values.map(function (r) { return [r[0] instanceof Date ? '' : String(r[0] == null ? '' : r[0])]; });
  const tz = pickTz_(ss, values.map(function (r) { return r[0]; }));
  const rowOf = {};
  const keys = [];
  values.forEach(function (r, i) {
    const key = keyOf_(r[0], displays[i][0], tz);
    keys.push(key);
    if (key && !rowOf[key]) rowOf[key] = FIRST_ROW + i;
  });
  return { count: count, rowOf: rowOf, keys: keys, values: values, displays: displays, tz: tz };
}

// ===== Hai tab mới: XUẤT HÀNG và THU CHI (chỉ admin và viewer xem được; chỉ admin ghi) =====
let SHEET_SALES = 'XUẤT HÀNG';
let SHEET_FIN = 'THU CHI';
// XUẤT HÀNG: A ngày | B trứng trắng | C đơn giá | D tiền trắng | E trứng vỡ | F trứng đỏ | G đơn giá đỏ | H tiền đỏ | I tổng tiền | K..N bảng theo đợt, O tên đợt
// THU CHI:  chi = A ngày, B nội dung, C thành tiền, D mục chi phí;  thu = F ngày, G nội dung, H thành tiền;  góp vốn = I..L (công thức, chỉ đọc)
const FIN_ACTIONS = { finList: 0, labList: 0, labFile: 0, labHist: 0, labAdd: 1, labDel: 1, labEdit: 1, labVerify: 1, labSo: 1, labFilePut: 1, salesSet: 1, periodSet: 1, periodClear: 1, finAdd: 1, finAddMany: 1, finEdit: 1, finClear: 1, tcCfgSet: 1, dupOkAdd: 1, tgSettle: 1 };

function dateKeyAny_(v, tz) {
  if (v instanceof Date) return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  return keyOf_(v, '', tz);
}
// Số trứng trắng / đỏ từng ngày ở tab TRANG TRẠI (nguồn của cột Số lượng ở tab XUẤT HÀNG)
// Bản đọc nhanh cho finList: sổ Trang trại vừa dựng (cùng đời dữ liệu) thì lấy trong bộ nhớ đệm, không đọc lại cả tab.
function farmEggsFast_(ss, tz, fresh) {
  const raw = fresh ? null : cacheGet_('listRaw', cacheGen_('F'));
  if (!raw || !Array.isArray(raw.keys) || !Array.isArray(raw.block)) return farmEggs_(ss, tz);
  const map = {};
  raw.keys.forEach(function (k, i) {
    if (!k || map[k]) return;
    const w = Number(raw.block[i][COL.white - COL.deaths]), r = Number(raw.block[i][COL.red - COL.deaths]);
    if ((isFinite(w) && w > 0) || (isFinite(r) && r > 0)) map[k] = { white: isFinite(w) ? Math.round(w) : 0, red: isFinite(r) ? Math.round(r) : 0 };
  });
  return map;
}
function farmEggs_(ss, tz) {
  const sh = ss.getSheetByName(SHEET_NAME), map = {};
  if (!sh) return map;
  const n = Math.max(0, sh.getLastRow() - FIRST_ROW + 1);
  if (!n) return map;
  sh.getRange(FIRST_ROW, 1, n, COL.red).getValues().forEach(function (x) {
    const k = dateKeyAny_(x[0], tz);
    if (!k || map[k]) return;
    const w = Number(x[COL.white - 1]), r = Number(x[COL.red - 1]);
    if ((isFinite(w) && w > 0) || (isFinite(r) && r > 0)) map[k] = { white: isFinite(w) ? Math.round(w) : 0, red: isFinite(r) ? Math.round(r) : 0 };
  });
  return map;
}
// ===== Tự nối cột Số lượng (trắng, đỏ) của tab XUẤT HÀNG với số trứng ở tab TRANG TRẠI =====
// Ô số lượng đang trống / bằng 0 / nối sai dòng -> đặt công thức tra theo NGÀY sang tab TRANG TRẠI (Sheet tự cập nhật, không phụ thuộc app).
// Nếu công thức không ra đúng số (ví dụ ngày ở hai tab khác kiểu) -> ghi thẳng số và đánh dấu ghi chú để lần sau tự cập nhật.
const AUTO_NOTE = 'Tự lấy từ tab TRANG TRẠI';
function salesQtyFormula_(row, farmCol) {
  const s = "'" + SHEET_NAME.replace(/'/g, "''") + "'!", look = 'INDEX(' + s + '$' + farmCol + ':$' + farmCol + ';MATCH($A' + row + ';' + s + '$A:$A;0))';
  return '=IFERROR(IF(' + look + '>0;' + look + ';"");"")';
}
function salesLinkPlan_(v, f, notes, eggs, tz, today) {
  let pre = true; try { pre = PropertiesService.getScriptProperties().getProperty(fk_('qtyPre')) !== '0'; } catch (e) { /* mặc định bật */ }
  const plan = [], lo = shiftKey_(today, -7), hi = shiftKey_(today, 45);
  v.forEach(function (x, i) {
    const key = dateKeyAny_(x[0], tz);
    if (!key) return;
    const fe = eggs[key];
    [[1, 'white'], [5, 'red']].forEach(function (p) {
      const idx = p[0], want = fe ? fe[p[1]] : 0, cur = x[idx], fx = String(f[i][idx] || ''), curN = cur === '' || cur === null ? 0 : Number(cur);
      const isAuto = fx.indexOf('MATCH(') >= 0;
      if (fx) {
        if (want > 0 && curN !== want) {
          if (isAuto) plan.push({ i: i, idx: idx, want: want, mode: 'value' });
          else if (!curN) plan.push({ i: i, idx: idx, want: want, mode: 'formula' });
        }
      } else if (cur === '' || cur === null || curN === 0) {
        if (want > 0 || (pre && key >= lo && key <= hi)) plan.push({ i: i, idx: idx, want: want, mode: 'formula' });
      } else if (String(notes[i][idx] || '') === AUTO_NOTE && want > 0 && curN !== want) {
        plan.push({ i: i, idx: idx, want: want, mode: 'value' });
      }
    });
  });
  return plan;
}
function shiftKey_(key, days) {
  const d = new Date(Date.UTC(+key.slice(0, 4), +key.slice(5, 7) - 1, +key.slice(8, 10)) + days * 86400000);
  return d.toISOString().slice(0, 10);
}
// Đọc tab XUẤT HÀNG, sửa các ô số lượng lệch; trả về số ô đã sửa. Gọi khi đang giữ khóa ghi.
function salesRelink_(ss, sheet, tz) {
  const n = Math.max(0, sheet.getLastRow() - FIRST_ROW + 1);
  if (!n) return 0;
  const rng = sheet.getRange(FIRST_ROW, 1, n, 7);
  const plan = salesLinkPlan_(rng.getValues(), rng.getFormulas(), rng.getNotes(), farmEggs_(ss, tz), tz, todayVn_());
  if (!plan.length) return 0;
  const cell = function (a) { return sheet.getRange(FIRST_ROW + a.i, a.idx + 1); };
  const fmt = function (c, a) { try { sheet.getRange(FIRST_ROW, a.idx + 1).copyTo(c, SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false); } catch (e) { c.setNumberFormat('#,##0'); } };
  const asValue = function (a) { const c = cell(a); c.setValue(a.want); c.setNote(AUTO_NOTE); fmt(c, a); };
  plan.forEach(function (a) {
    if (a.mode === 'value') { asValue(a); return; }
    const c = cell(a); c.setFormula(salesQtyFormula_(FIRST_ROW + a.i, a.idx === 1 ? 'F' : 'G')); if (a.want > 0) { c.setNote(''); fmt(c, a); }
  });
  SpreadsheetApp.flush();
  // kiểm tra lại: công thức phải ra đúng số trứng của ngày đó, không thì ghi thẳng số
  const after = sheet.getRange(FIRST_ROW, 1, n, 7).getValues();
  plan.forEach(function (a) {
    if (a.mode !== 'formula') return;
    const got = after[a.i][a.idx];
    if (a.want > 0 && Number(got) !== a.want) asValue(a);
    else if (a.want === 0 && got !== '' && got !== null && Number(got) !== 0) {   // công thức báo lỗi -> bỏ, và thôi không đặt sẵn công thức nữa
      cell(a).clearContent(); try { PropertiesService.getScriptProperties().setProperty(fk_('qtyPre'), '0'); } catch (e) { /* bỏ qua */ }
    }
  });
  SpreadsheetApp.flush();
  return plan.length;
}
// Ngày dạng yyyy-MM-dd và có thật trên lịch (31/02 bị từ chối), năm 2000–2100
function isDate_(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v == null ? '' : v));
  if (!m) return false;
  const y = +m[1], mo = +m[2], d = +m[3], t = new Date(Date.UTC(y, mo - 1, d));
  return y >= 2000 && y <= 2100 && t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}
// Chữ người dùng nhập bắt đầu bằng = + - @ thì thêm dấu ' để Google Sheet giữ nguyên là chữ, không hiểu thành công thức
function lit_(v) { const t = String(v == null ? '' : v); return /^[=+\-@]/.test(t) ? "'" + t : t; }
function money_(v) { const n = Number(v); return isFinite(n) ? Math.round(n) : 0; }
function cleanText_(v, n) { return String(v == null ? '' : v).replace(/[\r\n\t]+/g, ' ').trim().slice(0, n); }
function dateCell_(iso, ss) {
  const tz = ss.getSpreadsheetTimeZone();
  return Utilities.parseDate(iso + ' 12:00:00', tz, 'yyyy-MM-dd HH:mm:ss');
}
function lastRowOf_(sheet, cols) {
  const n = Math.max(0, sheet.getLastRow() - FIRST_ROW + 1);
  if (!n) return FIRST_ROW - 1;
  const vals = sheet.getRange(FIRST_ROW, 1, n, 8).getValues();
  let last = FIRST_ROW - 1;
  vals.forEach(function (r, i) { if (cols.some(function (c) { return r[c - 1] !== '' && r[c - 1] !== null; })) last = FIRST_ROW + i; });
  return last;
}

function finList_(ss, who, fresh) {
  const hit = fresh ? null : finHit_(who);
  if (hit) return out_(hit);
  const gen = cacheGen_('S'), res = finListBuild_(ss, who, fresh);
  if (res && res.ok) { res.gen = gen; cachePut_('finList', gen, res); cachePut_('finListLast', '', res); snapPut_('fin', res); }
  return out_(res);
}
// Thu chi / Xuất hàng trong bộ đệm; last = không có bản đúng đời thì lấy bản gần nhất (đánh dấu stale)
function finHit_(who, last) {
  const gen = cacheGen_('S'); let hit = cacheGet_('finList', gen), old = false;
  if (!hit && last) { hit = cacheGet_('finListLast', '') || snapGet_('fin'); old = true; }
  if (!hit) return null;
  hit.role = who.role; hit.today = todayVn_(); if (old) { delete hit.gen; hit.stale = 1; } else hit.gen = gen;
  return hit;
}
// Dựng sẵn Thu chi / Xuất hàng ở nền (sau khi chép sang V1) để máy mở sau có ngay
function finWarm_(who) {
  try { if (who.role === 'admin' && Date.now() - T0_ < 120000 && !cacheGet_('finList', cacheGen_('S'))) { const gen = cacheGen_('S'), res = finListBuild_(SpreadsheetApp.getActiveSpreadsheet(), who, false); if (res && res.ok) { res.gen = gen; cachePut_('finList', gen, res); cachePut_('finListLast', '', res); snapPut_('fin', res); } } } catch (e) { /* máy mở sau tự tải */ }
}
function finListBuild_(ss, who, fresh) {
  const sales = ss.getSheetByName(SHEET_SALES), fin = ss.getSheetByName(SHEET_FIN);
  if (!sales || !fin) return { ok: false, error: 'Không thấy tab "' + SHEET_SALES + '" hoặc "' + SHEET_FIN + '" trong file' };
  const tz = ss.getSpreadsheetTimeZone();
  const out = { ok: true, role: who.role, sales: [], periods: [], periodTotal: null, chi: [], thu: [], holders: [], today: todayVn_(), tcCfg: tcCfgRead_(), dupOk: dupOkRead_(), passLk: passLkRead_() };

  const sn = Math.max(0, sales.getLastRow() - FIRST_ROW + 1);
  if (sn) {
    // đọc luôn dòng 2 (dòng TỔNG) trong cùng một lệnh
    const readV = function () { const a = sales.getRange(FIRST_ROW - 1, 1, sn + 1, 15).getValues(); return { top: a[0], v: a.slice(1) }; };
    let got = readV(), v = got.v, f = sales.getRange(FIRST_ROW, 1, sn, 15).getFormulas(), eggs = farmEggsFast_(ss, tz, fresh);
    let notes = sales.getRange(FIRST_ROW, 1, sn, 7).getNotes();
    // tab XUẤT HÀNG có ô số lượng lệch với tab TRANG TRẠI -> sửa ngay trong Sheet rồi đọc lại
    try {
      if (salesLinkPlan_(v, f, notes, eggs, tz, todayVn_()).length) {
        const lock = LockService.getScriptLock(), had = lock.hasLock();
        if (had || lock.tryLock(8000)) {
          try { salesRelink_(ss, sales, tz); } finally { if (!had) lock.releaseLock(); }
          got = readV(); v = got.v; f = sales.getRange(FIRST_ROW, 1, sn, 15).getFormulas(); eggs = farmEggs_(ss, tz); notes = sales.getRange(FIRST_ROW, 1, sn, 7).getNotes();
        }
      }
    } catch (e) { /* không sửa được thì vẫn trả số liệu, app tự lấy số trứng từ tab TRANG TRẠI */ }
    // tên đợt (cột L) thường là chữ; chỉ đọc chữ hiển thị khi có ô bị Sheet hiểu thành ngày / số
    const lab = v.some(function (x) { return x[11] !== '' && x[11] !== null && typeof x[11] !== 'string'; }) ? sales.getRange(FIRST_ROW, 12, sn, 1).getDisplayValues() : v.map(function (x) { return [x[11]]; });
    const dateOfRow = {};
    v.forEach(function (x, i) { const k = dateKeyAny_(x[0], tz); if (k) dateOfRow[FIRST_ROW + i] = k; });
    // Bảng thống kê theo đợt ở bên phải tab (K: STT, L: ngày, M: số quả, N: thành tiền) — chỉ đọc
    v.forEach(function (x, i) {
      const label = String(lab[i][0] || '').trim();
      if (!label && (x[12] === '' || x[12] === null)) return;
      const m = String(f[i][12] || '').match(/sum\(\s*B(\d+)\s*:\s*B(\d+)\s*\)/i);
      out.periods.push({ row: FIRST_ROW + i, stt: x[10] === '' ? '' : String(x[10]), label: label, qty: money_(x[12]), amount: money_(x[13]), name: String(x[14] || '').trim(),
        from: m ? (dateOfRow[+m[1]] || '') : '', to: m ? (dateOfRow[+m[2]] || '') : '', open: /-\s*$/.test(label) });
    });
    const pt = [got.top[12], got.top[13]];
    if (pt[0] !== '' || pt[1] !== '') out.periodTotal = { qty: money_(pt[0]), amount: money_(pt[1]) };
    v.forEach(function (x, i) {
      const key = dateKeyAny_(x[0], tz);
      if (!key) return;
      // ô số lượng trống (chưa có số, hoặc công thức không ra kết quả) thì lấy số trứng của ngày đó từ tab TRANG TRẠI
      const fe = eggs[key] || { white: 0, red: 0 };
      const qty = (x[1] === '' || Number(x[1]) === 0) && fe.white > 0 ? fe.white : money_(x[1]), red = (x[5] === '' || Number(x[5]) === 0) && fe.red > 0 ? fe.red : money_(x[5]);
      out.sales.push({
        row: FIRST_ROW + i, date: key, qty: qty, price: money_(x[2]), broken: money_(x[4]), red: red, redPrice: money_(x[6]),
        qtyLinked: !!f[i][1] || notes[i][1] === AUTO_NOTE, redLinked: !!f[i][5] || notes[i][5] === AUTO_NOTE
      });
    });
  }

  const fn = Math.max(0, fin.getLastRow() - FIRST_ROW + 1);
  if (fn) {
    // một lần đọc cả dòng tổng (dòng 1) và các khoản; chữ hiển thị của ngày chỉ cần đọc thêm khi ngày bị nhập thành số
    const all = fin.getRange(1, 1, fn + FIRST_ROW - 1, 12).getValues(), top = all[0], v = all.slice(FIRST_ROW - 1);
    const odd = v.some(function (x) { return typeof x[0] === 'number' || typeof x[5] === 'number'; }), disp = odd ? fin.getRange(FIRST_ROW, 1, fn, 6).getDisplayValues() : null;
    const dText = function (i, j) { const x = v[i][j]; if (disp) return String(disp[i][j] || ''); return x instanceof Date ? (dateKeyAny_(x, tz) || '').split('-').reverse().join('/') : String(x == null ? '' : x); };
    v.forEach(function (x, i) {
      const row = FIRST_ROW + i;
      if (x[2] !== '' && x[2] !== null && isFinite(Number(x[2])) && (String(x[1]).trim() || Number(x[2]))) {
        out.chi.push({ row: row, date: dateKeyAny_(x[0], tz) || '', dateText: dText(i, 0), text: String(x[1] || ''), amount: money_(x[2]), cat: String(x[3] || '').trim(), lua: String(x[4] || '').trim().toUpperCase() });   // V2: cột E = lứa (trống = theo ngày)
      }
      if (x[7] !== '' && x[7] !== null && isFinite(Number(x[7])) && (String(x[6]).trim() || Number(x[7]))) {
        out.thu.push({ row: row, date: dateKeyAny_(x[5], tz) || '', dateText: dText(i, 5), text: String(x[6] || ''), amount: money_(x[7]) });
      }
    });
    // Bảng góp vốn (I..L, hàng 3..): chỉ đọc kết quả công thức
    for (let i = 0; i < Math.min(v.length, 12); i++) {
      const name = String(v[i][8] || '').trim();
      if (!name || /^total$/i.test(name)) continue;
      if (v[i][9] === '' || !isFinite(Number(v[i][9]))) continue;
      out.holders.push({ name: name, total: money_(v[i][9]), pct: Math.round(Number(v[i][10]) * 100) / 100, share: money_(v[i][11]) });
    }
    out.sheetTotals = { chi: money_(top[2]), thu: money_(top[7]), left: money_(top[9]) };
  }
  return out;
}

// ===== Tab XÉT NGHIỆM (kết quả xét nghiệm kháng thể HI: AI, ND...) =====
// Tự tạo tab khi có kết quả đầu tiên. Mỗi dòng một kết quả; có thể xem/sửa thẳng trong Sheet.
let SHEET_LAB = 'XÉT NGHIỆM';
const LAB_FOLDER = 'Trại gà - Phiếu xét nghiệm';   // thư mục Google Drive chứa tệp PDF/ảnh gốc
const LAB_HEAD = ['Mã', 'Ngày lấy mẫu', 'Ngày trả KQ', 'Loại XN', 'Mã mẫu lab', 'Nơi gửi', 'Nhà/đàn', 'Tuổi (tuần)', 'Vaccine', 'Ngày chủng cuối', 'Ngày sau chủng', 'Số mẫu', 'GMT', 'CV %', '% đạt', 'Phân bố hiệu giá', 'Ghi chú', 'Người nhập', 'Tệp gốc (Drive)'];
function labSheet_(ss, create) {
  let sh = ss.getSheetByName(SHEET_LAB);
  if (!sh && create) {
    sh = ss.insertSheet(SHEET_LAB);
    sh.getRange(1, 1, 1, LAB_HEAD.length).setValues([LAB_HEAD]);
    try { sh.setFrozenRows(1); sh.getRange(1, 1, 1, LAB_HEAD.length).setFontWeight('bold'); } catch (e) { /* bỏ qua */ }
  }
  return sh;
}
// Một dòng tab XÉT NGHIỆM → kết quả (dùng chung cho danh sách và cho "dấu số liệu" lúc duyệt)
function labRow_(x, tz, row) {
  let dist = {}; try { const d = JSON.parse(String(x[15] || '{}')); if (d && typeof d === 'object') dist = d; } catch (e) { dist = {}; }
  const f = function (v) { const z = Number(v); return v === '' || v === null || !isFinite(z) ? null : z; };
  return { row: row, id: String(x[0]), sampleDate: dateKeyAny_(x[1], tz) || '', reportDate: dateKeyAny_(x[2], tz) || '', type: String(x[3] || ''), labCode: String(x[4] || ''), farm: String(x[5] || ''), house: String(x[6] || ''),
    age: f(x[7]) || 0, vaccine: String(x[8] || ''), lastVac: dateKeyAny_(x[9], tz) || '', dpv: f(x[10]) || 0, n: f(x[11]) || 0, gmt: f(x[12]), cv: f(x[13]), pctOk: f(x[14]), dist: dist, note: String(x[16] || ''), by: String(x[17] || ''), file: String(x[18] || '') ? 1 : 0 };
}

// ----- Duyệt phiếu (máy chủ 23/12/2026-u) -----
// Tab XÉT NGHIỆM giữ nguyên cột A:S (vẫn chép sang V1 như cũ). Trạng thái duyệt nằm ở tab phụ LAB_META, lịch sử sửa/xoá ở LAB_AUDIT (chung các trại, cột Trại).
// Trạng thái: needs_review (chờ duyệt) · confirmed (đã duyệt) · legacy (phiếu có từ trước khi có chức năng duyệt) · void (đã xoá).
// 'Dấu số liệu' ghi lúc duyệt: ai sửa thẳng trong Sheet sau đó thì dấu lệch → phiếu tự về chờ duyệt.
const LAB_META = 'LAB_META', LAB_AUDIT = 'LAB_AUDIT', LAB_SCHEMA = 1;
const LAB_META_HEAD = ['Mã kết quả', 'Trại', 'Trạng thái', 'Phiên bản', 'Dấu số liệu', 'SHA-256 tệp', 'Người duyệt', 'Duyệt lúc', 'Tạo lúc', 'schemaVersion'];
const LAB_AUDIT_HEAD = ['Thời gian', 'Trại', 'Mã kết quả', 'Việc', 'Từ phiên bản', 'Đến phiên bản', 'Người làm', 'Mã người', 'Lý do', 'Số liệu trước đó', 'Mã thao tác'];
function labNow_() { return "'" + Utilities.formatDate(new Date(), TZ_VN, 'dd/MM/yyyy HH:mm:ss'); }
function labTxt_(v) { return v instanceof Date ? Utilities.formatDate(v, TZ_VN, 'dd/MM/yyyy HH:mm:ss') : String(v == null ? '' : v).replace(/^'/, ''); }   // giờ ghi dạng chữ (dấu ' đầu ô) để Google Sheet không đổi theo múi giờ của Sheet
function labNorm_(v) { return String(v || '').toLowerCase().replace(/[\s\/\\\-_.,()]+/g, ''); }   // "Mr Tuân/Đầu" = "Mr Tuân đầu"
function labFp_(o) {   // dấu số liệu của một kết quả (không gồm người nhập và tệp gốc)
  const d = {}; Object.keys(o.dist || {}).sort(function (a, b) { return a - b; }).forEach(function (k) { d['k' + k] = o.dist[k]; });
  const t = JSON.stringify([o.sampleDate, o.reportDate, o.type, o.labCode, o.farm, o.house, o.age, o.vaccine, o.lastVac, o.dpv, o.n, o.gmt, o.cv, o.pctOk, d, o.note]);
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  return 'f' + (a >>> 0).toString(36) + 'x' + (b >>> 0).toString(36);
}
function labTab_(ss, name, head, make) {
  let sh = ss.getSheetByName(name);
  if (!sh && make) { sh = ss.insertSheet(name); sh.getRange(1, 1, 1, head.length).setValues([head]); try { sh.setFrozenRows(1); sh.getRange(1, 1, 1, head.length).setFontWeight('bold'); sh.hideSheet(); } catch (e) { /* bỏ qua */ } }
  return sh;
}
function labMeta_(ss, make) {   // { sh, map: { mã: trạng thái… }, any }  – chỉ các dòng của trại đang chọn
  const sh = labTab_(ss, LAB_META, LAB_META_HEAD, make), n = sh ? Math.max(0, sh.getLastRow() - 1) : 0, out = { sh: sh, map: {}, any: false, last: n + 1 };
  if (n) sh.getRange(2, 1, n, LAB_META_HEAD.length).getValues().forEach(function (x, i) {
    if (String(x[1]) !== FARM_ || !String(x[0] || '').trim()) return; out.any = true;
    out.map[String(x[0])] = { row: 2 + i, st: String(x[2] || ''), rev: Number(x[3]) || 0, fp: String(x[4] || ''), sha: String(x[5] || ''), by: String(x[6] || ''), at: labTxt_(x[7]), created: labTxt_(x[8]) };
  });
  return out;
}
function labMetaPut_(M, id, m) {
  if (!m.row) m.row = ++M.last;
  M.sh.getRange(m.row, 1, 1, LAB_META_HEAD.length).setValues([[id, FARM_, m.st, m.rev, m.fp || '', m.sha || '', lit_(m.by || ''), m.at ? "'" + labTxt_(m.at) : '', m.created ? "'" + labTxt_(m.created) : '', LAB_SCHEMA]]); M.map[id] = m; M.any = true;
}
// Lần ghi đầu tiên của mỗi trại: đánh dấu các kết quả đang có là "phiếu cũ" (chạy lại không nhân đôi). Kết quả vào sổ sau đó mà không có dấu → chờ duyệt.
function labMetaReady_(ss, all, tz) {
  const M = labMeta_(ss, true); if (M.any) return M;
  const now = labNow_(), rows = [];
  all.forEach(function (x, i) { if (!String(x[0] || '').trim()) return; const o = labRow_(x, tz, 2 + i), m = { row: M.last + rows.length + 1, st: 'legacy', rev: 0, fp: labFp_(o), sha: '', by: '', at: '', created: now }; M.map[o.id] = m; rows.push([o.id, FARM_, m.st, 0, m.fp, '', '', '', now, LAB_SCHEMA]); });
  if (rows.length) { M.sh.getRange(M.last + 1, 1, rows.length, LAB_META_HEAD.length).setValues(rows); M.last += rows.length; M.any = true; }
  return M;
}
function labState_(M, o) {   // trạng thái đang có hiệu lực: { st: ok|wait|old, chg, rev, … }
  const m = M.map[o.id], fp = labFp_(o);
  if (!m) return { st: M.any ? 'wait' : 'old', rev: 0, fp: fp };
  const same = m.fp === fp, r = { st: m.st === 'confirmed' && same ? 'ok' : m.st === 'legacy' && same ? 'old' : 'wait', rev: m.rev, fp: fp };
  if (m.sha) r.sha = m.sha;
  if (r.st === 'ok') { r.vby = m.by; r.vat = m.at; }
  if (!same && (m.st === 'confirmed' || m.st === 'legacy')) r.chg = 1;   // số liệu bị sửa thẳng trong Sheet
  return r;
}
function labLog_(ss, who, id, act, from, to, reason, before, opId) {
  const sh = labTab_(ss, LAB_AUDIT, LAB_AUDIT_HEAD, true), snap = before ? JSON.stringify(before.map(function (v) { return v instanceof Date ? Utilities.formatDate(v, TZ_VN, 'yyyy-MM-dd') : v; })) : '';
  sh.getRange(sh.getLastRow() + 1, 1, 1, LAB_AUDIT_HEAD.length).setValues([[labNow_(), FARM_, id, act, from, to, lit_(who.name), String(who.id || ''), lit_(cleanText_(reason, 200)), snap, String(opId || '')]]);
}
function labBoss_(who) { return who.role === 'admin' && !who.mgr; }   // chỉ Quản trị được duyệt phiếu (Quản lý nhập được, chờ duyệt)
function labHist_(ss, body) {
  const id = String(body.id || ''), sh = labTab_(ss, LAB_AUDIT, LAB_AUDIT_HEAD, false), n = sh ? Math.max(0, sh.getLastRow() - 1) : 0, tz = ss.getSpreadsheetTimeZone(), out = [];
  if (id && n) sh.getRange(2, 1, n, LAB_AUDIT_HEAD.length).getValues().forEach(function (x) {
    if (String(x[1]) !== FARM_ || String(x[2]) !== id) return;
    let old = null; try { const j = x[9] ? JSON.parse(String(x[9])) : null; if (Array.isArray(j)) old = labRow_(j, tz, 0); } catch (e) { old = null; }
    out.push({ t: labTxt_(x[0]), act: String(x[3] || ''), from: Number(x[4]) || 0, to: Number(x[5]) || 0, who: String(x[6] || ''), why: String(x[8] || ''), old: old });
  });
  return out_({ ok: true, id: id, hist: out });
}
function labList_(ss, who, fresh) {
  const gen = cacheGen_('L'), hit = fresh ? null : cacheGet_('labList', gen);
  if (hit) { hit.role = who.role; hit.today = todayVn_(); hit.gen = gen; return out_(hit); }
  const sh = labSheet_(ss, false), tz = ss.getSpreadsheetTimeZone(), labs = [];
  const n = sh ? Math.max(0, sh.getLastRow() - 1) : 0;
  if (n) {
    const M = labMeta_(ss, false);
    sh.getRange(2, 1, n, LAB_HEAD.length).getValues().forEach(function (x, i) {
      if (!String(x[0] || '').trim() || !dateKeyAny_(x[1], tz)) return;
      const o = labRow_(x, tz, 2 + i), s = labState_(M, o); Object.keys(s).forEach(function (k) { o[k] = s[k]; }); labs.push(o);
    });
  }
  const res = { ok: true, labv: 2, labs: labs, so: labSoList_(ss), role: who.role, today: todayVn_(), gen: gen };
  cachePut_('labList', gen, res);
  return out_(res);
}
// Kiểm tra một kết quả gửi lên: trả { c } hoặc { err }. strict (app mới): số ngoài khoảng thì báo, không âm thầm bỏ trống.
function labClean_(it, tag, strict) {
  const sd = String(it.sampleDate || ''), rd = String(it.reportDate || ''), lv = String(it.lastVac || '');
  if (!isDate_(sd)) return { err: 'ngày lấy mẫu không hợp lệ' + tag + '.' };
  if ((rd && !isDate_(rd)) || (lv && !isDate_(lv))) return { err: 'ngày không hợp lệ' + tag + '.' };
  const type = cleanText_(it.type, 16).toUpperCase();
  if (!type) return { err: 'chưa chọn loại xét nghiệm' + tag + '.' };
  let bad = '';
  const dist = {}, dk = Object.keys(it.dist && typeof it.dist === 'object' ? it.dist : {});
  for (let j = 0; j < dk.length; j++) { const t = Number(dk[j]), c = Number(it.dist[dk[j]]); if (isFinite(t) && t >= 0 && t <= 20 && isFinite(c) && c > 0 && c <= 1000) dist[Math.round(t)] = Math.round(c); else if (c !== 0) bad = bad || 'phân bố hiệu giá'; }
  const num = function (v, max, name) { if (v === '' || v === null || v === undefined) return ''; const z = Number(v); if (isFinite(z) && z >= 0 && z <= max) return Math.round(z * 100) / 100; bad = bad || name; return ''; };
  const gmt = num(it.gmt, /ELISA/.test(type) ? 1000000 : 20, 'GMT');   // HI: log2 (≤ 20); ELISA: hiệu giá titer (hàng nghìn)
  const c = { sd: sd, rd: rd, lv: lv, type: type, code: cleanText_(it.labCode, 40), farm: cleanText_(it.farm, 120), house: cleanText_(it.house, 60), age: num(it.age, 200, 'tuổi gà'), vaccine: cleanText_(it.vaccine, 80),
    dpv: num(it.dpv, 2000, 'số ngày sau chủng'), n: num(it.n, 1000, 'số mẫu'), gmt: gmt, cv: num(it.cv, 200, 'CV'), pctOk: num(it.pctOk, 100, '% đạt'), dist: JSON.stringify(dist), note: cleanText_(it.note, 200), fk: it.fileK === undefined || it.fileK === null ? '' : String(it.fileK),
    sha: /^[0-9a-f]{64}$/.test(String(it.sha || '')) ? String(it.sha) : '', seen: (Array.isArray(it.seen) ? it.seen : []).map(String), rep: it.rep && it.rep.id ? { id: String(it.rep.id), rev: Number(it.rep.rev) || 0, fp: String(it.rep.fp || '') } : null };
  if (strict && bad) return { err: bad + ' không hợp lệ' + tag + '.' };
  if (gmt === '' && !Object.keys(dist).length) return { err: 'cần có GMT hoặc phân bố hiệu giá' + tag + '.' };
  return { c: c };
}
// Vì sao hai kết quả bị coi là có thể trùng: code = cùng mã mẫu + loại + nhà; same = cùng loại + nhà + ngày lấy mẫu; file = cùng một tệp phiếu + loại
function labDup_(c, o) {
  if (c.type !== String(o.type || '').toUpperCase()) return '';
  const h = labNorm_(c.house) === labNorm_(o.house);
  if (h && c.code && c.code === o.code) return 'code';
  if (h && c.sd === o.sd) return 'same';
  return c.sha && c.sha === o.sha ? 'file' : '';
}
function labRowPut_(sh, ss, row, id, c, name, file) {
  sh.getRange(row, 1, 1, LAB_HEAD.length).setValues([[id, dateCell_(c.sd, ss), c.rd ? dateCell_(c.rd, ss) : '', lit_(c.type), lit_(c.code), lit_(c.farm), lit_(c.house), c.age, lit_(c.vaccine), c.lv ? dateCell_(c.lv, ss) : '', c.dpv, c.n, c.gmt, c.cv, c.pctOk, c.dist, lit_(c.note), lit_(name), file]]);
  try { sh.getRange(row, 2, 1, 2).setNumberFormat('dd/MM/yyyy'); sh.getRange(row, 10).setNumberFormat('dd/MM/yyyy'); } catch (e) { /* bỏ qua */ }
}
// Ghi trạng thái cho dòng VỪA ghi: đọc lại đúng những gì Sheet đang giữ rồi mới đánh dấu đã duyệt
function labConfirm_(ss, sh, M, id, row, who) {
  SpreadsheetApp.flush(); const m = M.map[id];
  m.st = 'confirmed'; m.fp = labFp_(labRow_(sh.getRange(row, 1, 1, LAB_HEAD.length).getValues()[0], ss.getSpreadsheetTimeZone(), row)); m.by = who.name; m.at = labNow_(); labMetaPut_(M, id, m);
}
function labWrite_(ss, who, action, body) {
  const tz = ss.getSpreadsheetTimeZone(), sure = body.verify === 1 && labBoss_(who);
  if (action !== 'labAdd') {   // labDel · labEdit · labVerify: một kết quả theo mã, kiểm tra không ai sửa trước đó
    const sh = labSheet_(ss, false), id = String(body.id || ''), n = sh ? Math.max(0, sh.getLastRow() - 1) : 0;
    if (action === 'labVerify' && !labBoss_(who)) return reject_('chỉ tài khoản Quản trị mới duyệt được phiếu xét nghiệm.');
    if (!id || !n) return reject_('không thấy kết quả.');
    const all = sh.getRange(2, 1, n, LAB_HEAD.length).getValues(), at = all.findIndex(function (x) { return String(x[0]) === id; });
    if (at < 0) return reject_('không thấy kết quả (có thể đã xóa).');
    const M = labMetaReady_(ss, all, tz), o = labRow_(all[at], tz, 2 + at), s = labState_(M, o), row = 2 + at, m = M.map[id] || { st: 'needs_review', rev: 0, fp: '', sha: '', created: labNow_() };
    if (body.rev === undefined ? action !== 'labDel' : Number(body.rev) !== s.rev || String(body.fp || '') !== s.fp) return out_({ ok: false, stale: 1, error: 'Không được lưu: kết quả này vừa được sửa ở nơi khác. Hãy xem lại số mới rồi làm lại.' });
    if (action === 'labDel') {
      labLog_(ss, who, id, 'xoá', s.rev, s.rev + 1, body.why, all[at], body.opId);
      m.st = 'void'; m.rev = s.rev + 1; m.by = ''; m.at = ''; labMetaPut_(M, id, m);
      sh.getRange(row, 1, 1, LAB_HEAD.length).clearContent(); return out_({ ok: true, row: row });
    }
    if (action === 'labVerify') {
      const on = body.on !== 0;
      labLog_(ss, who, id, on ? 'duyệt' : 'bỏ duyệt', s.rev, s.rev + 1, body.why, null, body.opId);
      m.rev = s.rev + 1; if (on) { M.map[id] = m; labConfirm_(ss, sh, M, id, row, who); } else { m.st = 'needs_review'; m.by = ''; m.at = ''; labMetaPut_(M, id, m); }
      return out_({ ok: true, id: id, st: on ? 'ok' : 'wait', rev: m.rev });
    }
    if (action === 'labFilePut') {   // gắn phiếu gốc cho kết quả chưa có tệp (không thay tệp đã có)
      const f = body.file || {}; if (String(all[at][18] || '')) return reject_('kết quả này đã có phiếu gốc.');
      if (!f.b64 || String(f.b64).length > 14e6 || !/^(application\/pdf|image\/)/.test(String(f.mime || ''))) return reject_('chỉ nhận tệp PDF hoặc ảnh dưới 10 MB.');
      let fid = ''; try { fid = labFolder_().createFile(Utilities.newBlob(Utilities.base64Decode(String(f.b64)), cleanText_(f.mime, 80), cleanText_(f.name, 120) || 'phieu-xet-nghiem')).getId(); }
      catch (e) { return reject_('chưa lưu được tệp vào Google Drive (' + (e && e.message || e) + ').'); }
      labLog_(ss, who, id, 'gắn phiếu gốc', s.rev, s.rev + 1, '', null, body.opId);
      sh.getRange(row, 19).setValue(fid); m.rev = s.rev + 1; if (/^[0-9a-f]{64}$/.test(String(f.sha || ''))) m.sha = f.sha; labMetaPut_(M, id, m);
      return out_({ ok: true, id: id, rev: m.rev });
    }
    const r = labClean_(body.lab || {}, '', true); if (r.err) return reject_(r.err);
    labLog_(ss, who, id, 'sửa', s.rev, s.rev + 1, body.why, all[at], body.opId);
    m.st = 'needs_review'; m.rev = s.rev + 1; m.by = ''; m.at = ''; labMetaPut_(M, id, m);   // về "chờ duyệt" TRƯỚC khi đổi số: lỗi giữa chừng thì phiếu không lọt vào biểu đồ
    labRowPut_(sh, ss, row, id, r.c, String(all[at][17] || '') || who.name, String(all[at][18] || ''));
    if (sure) labConfirm_(ss, sh, M, id, row, who);
    return out_({ ok: true, id: id, row: row, st: sure ? 'ok' : 'wait', rev: m.rev });
  }
  const items = (Array.isArray(body.items) ? body.items : (body.lab ? [body.lab] : [])).slice(0, 20);
  if (!items.length) return reject_('chưa có kết quả nào để lưu.');
  const clean = [], strict = body.chk === 1;
  for (let k = 0; k < items.length; k++) { const r = labClean_(items[k] || {}, items.length > 1 ? ' (kết quả ' + (k + 1) + ')' : '', strict); if (r.err) return reject_(r.err); clean.push(r.c); }
  const sh = labSheet_(ss, true), n = Math.max(0, sh.getLastRow() - 1), all = n ? sh.getRange(2, 1, n, LAB_HEAD.length).getValues() : [];
  const M = labMetaReady_(ss, all, tz), cur = [];
  let last = 1; all.forEach(function (x, i) { if (!String(x[0] || '').trim()) return; last = 2 + i; const o = labRow_(x, tz, 2 + i), s = labState_(M, o); cur.push({ id: o.id, row: o.row, raw: x, o: o, s: s, type: o.type, code: o.labCode, house: o.house, sd: o.sampleDate, sha: s.sha || '' }); });
  if (strict) {   // app mới: có kết quả trùng mà người dùng chưa chọn cách xử lý thì KHÔNG ghi gì, trả danh sách để hỏi
    const dups = [];
    for (let k = 0; k < clean.length; k++) {
      const c = clean[k], ok = function (id) { return c.seen.indexOf(id) >= 0 || (c.rep && c.rep.id === id); };
      if (c.rep) {
        const t = cur.filter(function (x) { return x.id === c.rep.id; })[0];
        if (!t || t.s.rev !== c.rep.rev || t.s.fp !== c.rep.fp) return out_({ ok: false, stale: 1, error: 'Không được lưu: kết quả cũ định thay vừa được sửa hoặc xóa ở nơi khác. Hãy xem lại rồi chọn lại.' });
        if (clean.some(function (y, j) { return j < k && y.rep && y.rep.id === c.rep.id; })) return reject_('hai kết quả cùng thay một kết quả cũ. Hãy chọn lại.');
      }
      cur.forEach(function (x) { const w = labDup_(c, x); if (w && !ok(x.id)) dups.push({ i: k, id: x.id, why: w }); });
      clean.forEach(function (y, j) { if (j < k && !ok('b' + j)) { const w = labDup_(c, y); if (w) dups.push({ i: k, id: 'b' + j, why: w }); } });
    }
    if (dups.length) return out_({ ok: false, dups: dups, error: 'Chưa lưu: có kết quả trùng với kết quả đã có. Hãy chọn thay kết quả cũ, lưu riêng hoặc bỏ.' });
  }
  const fileIds = {}; let fileErr = '';
  (Array.isArray(body.files) ? body.files : []).slice(0, 10).forEach(function (f) {   // lưu tệp gốc (PDF/ảnh) vào Google Drive để xem lại
    if (fileErr || !f || !f.b64 || String(f.b64).length > 14e6) return;
    try { fileIds[String(f.k)] = labFolder_().createFile(Utilities.newBlob(Utilities.base64Decode(String(f.b64)), cleanText_(f.mime, 80) || 'application/octet-stream', cleanText_(f.name, 120) || 'phieu-xet-nghiem')).getId(); }
    catch (e) { fileErr = 'Chưa lưu được tệp gốc vào Google Drive (' + (e && e.message || e) + '). Trong Apps Script hãy chạy hàm capQuyenDrive một lần để cấp quyền.'; }
  });
  if (Object.keys(fileIds).length) try { if (!String(sh.getRange(1, LAB_HEAD.length).getValue() || '')) sh.getRange(1, LAB_HEAD.length).setValue(LAB_HEAD[LAB_HEAD.length - 1]); } catch (e) { /* bỏ qua */ }
  const saved = [];
  clean.forEach(function (c) {
    // app mới: chỉ thay kết quả người dùng đã chọn. App bản cũ (chưa biết hỏi): cùng mã mẫu + loại + nhà thì thay như trước, nhưng số cũ được giữ trong lịch sử.
    const t = c.rep ? cur.filter(function (x) { return x.id === c.rep.id; })[0]
      : !strict && c.code ? cur.filter(function (x) { return x.code === c.code && x.type.toUpperCase() === c.type && x.house.toLowerCase().replace(/\s+/g, '') === c.house.toLowerCase().replace(/\s+/g, ''); })[0] : null;
    const row = t ? t.row : ++last, id = t ? t.id : Utilities.formatDate(new Date(), TZ_VN, 'yyMMddHHmmss') + row, newFile = (c.fk !== '' && fileIds[c.fk]) || '', file = newFile || (t ? String(t.raw[18] || '') : '');
    const old = M.map[id], rev = (t ? t.s.rev : 0) + 1;
    labLog_(ss, who, id, t ? 'thay' : 'thêm', t ? t.s.rev : 0, rev, body.why, t ? t.raw : null, body.opId);
    labMetaPut_(M, id, { row: old ? old.row : 0, st: 'needs_review', rev: rev, fp: '', sha: c.sha || (file && !newFile && old ? old.sha : ''), created: old && old.created || labNow_() });
    labRowPut_(sh, ss, row, id, c, who.name, file);
    if (sure) labConfirm_(ss, sh, M, id, row, who);
    saved.push({ id: id, row: row, updated: !!t, st: sure ? 'ok' : 'wait', rev: rev });
    const raw = sh.getRange(row, 1, 1, LAB_HEAD.length).getValues()[0], o = labRow_(raw, tz, row), e = { id: id, row: row, raw: raw, o: o, s: labState_(M, o), type: c.type, code: c.code, house: c.house, sd: c.sd, sha: c.sha };
    if (t) cur[cur.indexOf(t)] = e; else cur.push(e);
  });
  return out_({ ok: true, labv: 2, saved: saved, fileErr: fileErr });
}
// ----- Sổ theo dõi của mục Xét nghiệm (máy chủ 23/12/2026-v): tab LAB_SO, chung các trại, chỉ tạo khi ghi lần đầu -----
// Loại: vac (vaccine) · test (lịch lấy mẫu) · event (hiện tượng, cám, nước, nhiệt độ…) · pcr (kết quả PCR nhập tay) · rule (ngưỡng bác sĩ đã duyệt) · fb (phản hồi cảnh báo)
// Trạng thái: wait (kế hoạch chờ Quản trị xác nhận) · plan (kế hoạch đã xác nhận) · done (đã làm / đã ghi) · void (đã bỏ). Không xoá dòng; mọi thay đổi vào LAB_AUDIT.
const LAB_SO = 'LAB_SO', LAB_SO_HEAD = ['Mã', 'Trại', 'Loại', 'Ngày', 'Nhà/đàn', 'Bệnh', 'Nội dung', 'Chi tiết (JSON)', 'Trạng thái', 'Phiên bản', 'Người ghi', 'Ghi lúc', 'schemaVersion'];
const LAB_SO_KIND = { vac: 1, test: 1, event: 1, pcr: 1, rule: 1, fb: 1 };
function labSoRow_(x, row, tz) {
  let d = {}; try { d = JSON.parse(String(x[7] || '{}')) || {}; } catch (e) { d = {}; }
  return { row: row, id: String(x[0]), k: String(x[2]), date: dateKeyAny_(x[3], tz) || labTxt_(x[3]), house: labTxt_(x[4]), dis: labTxt_(x[5]), name: labTxt_(x[6]), d: d, st: String(x[8]), rev: Number(x[9]) || 0, by: labTxt_(x[10]), at: labTxt_(x[11]) };
}
function labSoRead_(ss) {
  const sh = labTab_(ss, LAB_SO, LAB_SO_HEAD, false), n = sh ? Math.max(0, sh.getLastRow() - 1) : 0, tz = ss.getSpreadsheetTimeZone(), out = [];
  if (n) sh.getRange(2, 1, n, LAB_SO_HEAD.length).getValues().forEach(function (x, i) { if (String(x[1]) === FARM_ && String(x[0] || '').trim()) out.push(labSoRow_(x, 2 + i, tz)); });
  return out;
}
function labSoList_(ss) { return labSoRead_(ss).filter(function (o) { return o.st !== 'void'; }).map(function (o) { delete o.row; return o; }); }
function labSoClean_(k, it, st) {   // trả { o } hoặc { err }
  const d = String(it.date || ''), today = todayVn_(), t = function (v, n) { return cleanText_(v, n); }, o = { k: k, date: d, house: t(it.house, 60), dis: t(it.dis, 24).toUpperCase(), name: t(it.name, 120), d: {} }, src = it.d && typeof it.d === 'object' ? it.d : {};
  if (!isDate_(d)) return { err: 'ngày không hợp lệ.' };
  if ((k === 'event' || k === 'pcr' || k === 'fb' || st === 'done') && k !== 'rule' && d > today) return { err: 'việc đã làm thì ngày không được sau hôm nay.' };
  const num = function (v, max) { if (v === '' || v === null || v === undefined) return null; const z = Number(v); return isFinite(z) && z >= 0 && z <= max ? Math.round(z * 100) / 100 : NaN; };
  ({ vac: ['lot', 'note'], test: ['note'], event: ['unit', 'note'], pcr: ['sample', 'kit', 'ct', 'qc', 'note'], rule: ['source', 'vet', 'kit'], fb: ['key', 'say', 'note'] })[k].forEach(function (f) { const v = t(src[f], 200); if (v) o.d[f] = v; });
  if (k === 'vac' && !o.name && !o.dis) return { err: 'hãy nhập tên vaccine hoặc bệnh.' };
  if (k === 'event') { if (!o.name) return { err: 'hãy ghi hiện tượng.' }; const v = num(src.val, 1e7); if (v !== v) return { err: 'số đo không hợp lệ.' }; if (v !== null) o.d.val = v; }
  if (k === 'pcr') { if (!o.dis) return { err: 'hãy nhập tác nhân xét nghiệm.' }; if (!o.name) return { err: 'hãy ghi kết luận của phòng xét nghiệm.' }; }
  if (k === 'fb' && (!o.d.key || ['huuich', 'nham', 'chuaro', 'nguyennhan'].indexOf(o.d.say) < 0)) return { err: 'phản hồi không hợp lệ.' };
  if (k === 'rule') {
    const a = num(src.min, 1e6), b = num(src.good, 1e6);
    if (!o.dis) return { err: 'hãy chọn loại xét nghiệm.' }; if (!(a > 0) || !(b >= a)) return { err: 'mức tốt phải bằng hoặc cao hơn mức bảo hộ, và đều lớn hơn 0.' };
    if (!/ELISA/.test(o.dis) && b > 20) return { err: 'ngưỡng HI ghi theo log2, không quá 20.' };
    if (!o.d.vet || !o.d.source) return { err: 'ngưỡng phải có tên bác sĩ thú y duyệt và nguồn.' }; o.d.min = a; o.d.good = b;
  }
  return { o: o };
}
function labSoWrite_(ss, who, body) {
  const boss = labBoss_(who), all = labSoRead_(ss), act = String(body.act || 'put'), cur = body.id ? all.filter(function (x) { return x.id === String(body.id); })[0] : null;
  if (body.id && (!cur || cur.st === 'void')) return reject_('không thấy mục này (có thể đã bỏ).');
  if (cur && Number(body.rev) !== cur.rev) return out_({ ok: false, stale: 1, error: 'Không được lưu: mục này vừa được sửa ở nơi khác. Hãy xem lại số mới rồi làm lại.' });
  const kind = cur ? cur.k : String(body.kind || ''); if (!Object.prototype.hasOwnProperty.call(LAB_SO_KIND, kind)) return reject_('loại ghi không hợp lệ.');
  if (kind === 'rule' && !boss) return reject_('chỉ tài khoản Quản trị mới nhập được ngưỡng bác sĩ duyệt.');
  const planK = kind === 'vac' || kind === 'test'; let o, st, why = '';
  if (act === 'st') {
    if (!cur) return reject_('không thấy mục này.'); st = String(body.st || ''); o = cur;
    if (['plan', 'done', 'void'].indexOf(st) < 0 || (st !== 'void' && !planK)) return reject_('trạng thái không hợp lệ.');
    if (st === 'plan' && !boss) return reject_('chỉ tài khoản Quản trị mới xác nhận được kế hoạch.');
    if (st === 'done') { const c = labSoClean_(kind, { date: body.date || cur.date, house: cur.house, dis: cur.dis, name: cur.name, d: cur.d }, 'done'); if (c.err) return reject_(c.err); if (body.date && body.date !== cur.date) c.o.d.plan = cur.date; o = c.o; }
    why = { plan: 'xác nhận kế hoạch', done: 'đánh dấu đã làm', void: 'bỏ' }[st];
  } else {
    st = planK ? (body.st === 'done' ? 'done' : boss ? 'plan' : 'wait') : 'done';
    const c = labSoClean_(kind, body.item || {}, st); if (c.err) return reject_(c.err); o = c.o; why = cur ? 'sửa' : 'thêm';
    if (cur && cur.d.plan) o.d.plan = cur.d.plan;
    if (kind === 'vac' && body.sure !== 1) { const h = all.filter(function (x) { return x !== cur && x.k === 'vac' && x.st !== 'void' && x.date === o.date && labNorm_(x.house) === labNorm_(o.house) && labNorm_(x.name + x.dis) === labNorm_(o.name + o.dis); })[0]; if (h) return out_({ ok: false, dup: 1, twin: h.id, error: 'Chưa lưu: đã có mũi vaccine này cùng ngày, cùng nhà. Bấm lưu lần nữa nếu đúng là hai mũi khác nhau.' }); }
    if (kind === 'fb' && !cur) { const h = all.filter(function (x) { return x.k === 'fb' && x.st !== 'void' && x.d.key === o.d.key; })[0]; if (h) { return labSoPut_(ss, who, h, o, 'done', 'sửa', body); } }
  }
  return labSoPut_(ss, who, cur, o, st, why, body);
}
function labSoPut_(ss, who, cur, o, st, why, body) {
  const sh = labTab_(ss, LAB_SO, LAB_SO_HEAD, true), row = cur ? cur.row : sh.getLastRow() + 1, id = cur ? cur.id : 'S' + Utilities.formatDate(new Date(), TZ_VN, 'yyMMddHHmmss') + row, rev = (cur ? cur.rev : 0) + 1;
  labLog_(ss, who, id, why, rev - 1, rev, '', null, body.opId);
  if (cur) { const a = ss.getSheetByName(LAB_AUDIT); a.getRange(a.getLastRow(), 10).setValue(JSON.stringify({ k: cur.k, date: cur.date, house: cur.house, dis: cur.dis, name: cur.name, d: cur.d, st: cur.st })); }
  sh.getRange(row, 1, 1, LAB_SO_HEAD.length).setValues([[id, FARM_, o.k, "'" + o.date, lit_(o.house), lit_(o.dis), lit_(o.name), JSON.stringify(o.d), st, rev, lit_(who.name), labNow_(), LAB_SCHEMA]]);
  return out_({ ok: true, id: id, st: st, rev: rev });
}
function labFolder_() {
  const it = DriveApp.getFoldersByName(LAB_FOLDER);
  return it.hasNext() ? it.next() : DriveApp.createFolder(LAB_FOLDER);
}
function labFile_(ss, body) {   // trả tệp gốc của một kết quả (chỉ tệp đã gắn với kết quả trong tab XÉT NGHIỆM)
  const sh = labSheet_(ss, false), id = String(body.id || ''), n = sh ? Math.max(0, sh.getLastRow() - 1) : 0;
  if (!id || !n) return reject_('không thấy kết quả.');
  const vals = sh.getRange(2, 1, n, LAB_HEAD.length).getValues();
  for (let i = 0; i < n; i++) if (String(vals[i][0]) === id) {
    const fid = String(vals[i][18] || '');
    if (!fid) return reject_('kết quả này chưa có tệp gốc.');
    try { const f = DriveApp.getFileById(fid), b = f.getBlob(); return out_({ ok: true, name: f.getName(), mime: b.getContentType(), b64: Utilities.base64Encode(b.getBytes()) }); }
    catch (e) { return reject_('không mở được tệp gốc trên Google Drive (' + (e && e.message || e) + ').'); }
  }
  return reject_('không thấy kết quả (có thể đã xóa).');
}
// Chạy hàm này MỘT LẦN trong trình soạn Apps Script (chọn capQuyenDrive → Chạy) để cấp quyền lưu tệp xét nghiệm vào Google Drive.
function capQuyenDrive() { labFolder_(); }

// ===== Cài đặt khấu hao của tab Tài chính (dùng chung mọi máy, lưu trong Script Properties) =====
// { cats: { "<tên mục chi>": số tháng (0 = chi phí vận hành) }, salv: { "<nhóm>": giá trị thu hồi cuối kỳ (đ) }, texts: [ { key: "<chữ trong nội dung>", months: số tháng } ] }
function dupOkRead_() { try { const v = JSON.parse(PropertiesService.getScriptProperties().getProperty(fk_('dupOk')) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
// Cặp chuyển nhầm – hoàn lại do người dùng xác nhận: { ok: [[mã chi, mã thu]], no: [[mã chi, mã thu]] }. Mã = ngày|tiền|băm nội dung (app tính),
// không theo số dòng nên chèn / sắp xếp dòng vẫn đúng; sửa khoản thì cặp tự hết hiệu lực.
function passLkRead_() { try { const v = JSON.parse(PropertiesService.getScriptProperties().getProperty(fk_('passLk')) || '{}'); return { ok: Array.isArray(v.ok) ? v.ok : [], no: Array.isArray(v.no) ? v.no : [] }; } catch (e) { return { ok: [], no: [] }; } }
function tcCfgRead_() {
  try { const v = PropertiesService.getScriptProperties().getProperty(fk_('tcCfg')); return v ? JSON.parse(v) : null; } catch (e) { return null; }
}
function tcCfgClean_(c) {
  const out = { rearCap: !!(c && c.rearCap === true), cats: {}, salv: {}, salvF: {}, texts: [] }, num = function (v) { const n = Math.round(Number(v)); return isFinite(n) && n >= 0 && n <= 600 ? n : null; };
  if (c && c.cats && typeof c.cats === 'object') Object.keys(c.cats).slice(0, 200).forEach(function (k) { const n = num(c.cats[k]); if (n !== null && String(k).trim()) out.cats[String(k).trim().slice(0, 120)] = n; });
  if (c && c.salv && typeof c.salv === 'object') Object.keys(c.salv).slice(0, 200).forEach(function (k) { const n = Math.round(Number(c.salv[k])); if (isFinite(n) && n > 0 && n < 1e13 && String(k).trim()) out.salv[String(k).trim().slice(0, 140)] = n; });
  if (c && c.salvF && typeof c.salvF === 'object') Object.keys(c.salvF).slice(0, 50).forEach(function (k) { const f = c.salvF[k] || {}, p = Number(f.p), w = Number(f.w), n = Math.round(Number(f.n) || 0); if (String(k).trim() && p > 0 && p < 1e8 && w > 0 && w < 1000) out.salvF[String(k).trim().slice(0, 140)] = { p: p, w: w, n: n > 0 && n < 1e8 ? n : 0 }; });   // công thức thu hồi: đơn giá/kg × kg/con × số gà (0 = tự lấy gà còn lại)
  if (c && Array.isArray(c.texts)) c.texts.slice(0, 50).forEach(function (t) { const k = String(t && t.key || '').trim().slice(0, 80), n = num(t && t.months); if (k && n !== null) out.texts.push({ key: k, months: n }); });
  return out;
}

// Google gom các lệnh ghi lại, tới cuối mới ghi thật. Phải ghi xong hẳn TRƯỚC khi đổi "đời" dữ liệu và nhả khoá: nếu không, máy khác đọc đúng lúc đó
// sẽ lấy số CŨ rồi nhớ lại tới 6 giờ. Lỗi lúc ghi thật (vd vùng bị khoá) cũng được báo về app thay vì báo "đã ghi".
function finDone_(res) {
  SpreadsheetApp.flush();
  // lần trước đã ghi dở mà nay bị từ chối (vd lứa vừa bị xoá khỏi danh mục): không được báo là "chưa ghi gì"
  if (WAL_ && WAL_.w && lastOut_ && lastOut_.ok === false && !lastOut_.unsure) return unsure_('Lần ghi trước bị ngắt giữa chừng, nay không ghi tiếp được (' + String(lastOut_.error || '').replace(/^Không được lưu: /, '').replace(/\.$/, '') + ').');
  return res;
}
function finWrite_(ss, who, action, body) {
  if (who.role !== 'admin') return out_({ ok: false, error: 'Chỉ quản trị viên mới được sửa hai trang Xuất hàng và Thu chi' });

  if (action === 'dupOkAdd') {   // "Các khoản này đều đúng" ở Kiểm tra số liệu: lưu chung cho mọi máy
    const set = dupOkRead_();
    (Array.isArray(body.keys) ? body.keys : []).slice(0, 100).forEach(function (k) { k = String(k || '').slice(0, 200); if (k && set.indexOf(k) < 0) set.push(k); });
    let keep = set.slice(-600); while (keep.length && JSON.stringify(keep).length > 8000) keep = keep.slice(1);   // Script Properties: mỗi khoá tối đa 9 KB
    PropertiesService.getScriptProperties().setProperty(fk_('dupOk'), JSON.stringify(keep));
    return out_({ ok: true, dupOk: keep });
  }

  if (action === 'tcCfgSet' && body.passOp) {   // đi chung tên lệnh với cài đặt để máy chủ bản cũ vẫn nhận (app gửi kèm cfg y nguyên)
    const o = body.passOp, re = /^\d{4}-\d{2}-\d{2}\|\d{1,13}\|[0-9a-z]{1,16}(#\d{1,3})?$/, pr = [String(o.c || ''), String(o.t || '')], l = passLkRead_();
    if (!pr.every(function (x) { return re.test(x); }) || (o.to !== 'ok' && o.to !== 'no' && o.to !== '')) return reject_('cặp giao dịch không hợp lệ.');
    ['ok', 'no'].forEach(function (k) { l[k] = l[k].filter(function (x) { return !(x[0] === pr[0] && x[1] === pr[1]) && !(o.to === 'ok' && k === 'ok' && (x[0] === pr[0] || x[1] === pr[1])); }); });
    if (o.to) l[o.to].push(pr);
    const t = JSON.stringify(l); if (t.length > 8500) return reject_('đã lưu quá nhiều cặp chuyển nhầm.');
    PropertiesService.getScriptProperties().setProperty(fk_('passLk'), t);
    return out_({ ok: true, passLk: l });
  }
  if (action === 'tcCfgSet') {
    const cfg = tcCfgClean_(body.cfg);
    PropertiesService.getScriptProperties().setProperty(fk_('tcCfg'), JSON.stringify(cfg));
    return out_({ ok: true, tcCfg: cfg });
  }

  if (action === 'labAdd' || action === 'labDel' || action === 'labEdit' || action === 'labVerify' || action === 'labFilePut') return labWrite_(ss, who, action, body);
  if (action === 'labSo') return labSoWrite_(ss, who, body);

  if (action === 'salesSet') {
    const sheet = ss.getSheetByName(SHEET_SALES);
    if (!sheet) return out_({ ok: false, error: 'Không thấy tab "' + SHEET_SALES + '"' });
    const tz = ss.getSpreadsheetTimeZone();
    const n = Math.max(0, sheet.getLastRow() - FIRST_ROW + 1);
    const rng = n ? sheet.getRange(FIRST_ROW, 1, n, 9) : null;
    const vals = rng ? rng.getValues() : [], forms = rng ? rng.getFormulas() : [];
    const rowOf = {}; vals.forEach(function (x, i) { const k = dateKeyAny_(x[0], tz); if (k && rowOf[k] === undefined) rowOf[k] = i; });
    const num = function (x) { const v = Number(x); return isFinite(v) && v >= 0 && v <= 1e9 ? Math.round(v) : null; };
    let targets = []; const extra = [], done = [];
    if (body.range) {   // đặt cùng một đơn giá cho nhiều ngày
      const a = String(body.range.from || ''), b = String(body.range.to || '');
      if (!isDate_(a) || !isDate_(b) || a > b) return reject_('khoảng ngày không hợp lệ.');
      if (body.base && typeof body.base === 'object') {   // base: { ngày: [[giá trắng, giá đỏ], …] } = các ngày + giá app đang hiện lúc bấm
        Object.keys(body.base).sort().forEach(function (k) { if (isDate_(k) && k >= a && k <= b) targets.push({ date: k, price: body.price, redPrice: body.redPrice, seen: Array.isArray(body.base[k]) ? body.base[k] : [] }); });
        Object.keys(rowOf).forEach(function (k) { if (k >= a && k <= b && !body.base[k]) extra.push(k); });
      } else Object.keys(rowOf).forEach(function (k) { if (k >= a && k <= b) targets.push({ date: k, price: body.price, redPrice: body.redPrice }); });
    } else targets = body.rows || [];
    if (targets.length > 400) return reject_('quá nhiều ngày một lần (tối đa 400).');
    // Gom mọi thay đổi rồi ghi theo từng dải ô liền nhau (1 lần ghi cho cả dải) -> nhanh hơn nhiều so với ghi từng ô
    let updated = 0; const missing = [], conflicts = [], dirty = {};   // dirty[cột] = { chỉ số dòng: giá trị }
    const put = function (i, col, val) { (dirty[col] = dirty[col] || {})[i] = val; };
    targets.forEach(function (t) {
      const i = rowOf[String(t.date)];
      if (i === undefined) { missing.push(t.date); return; }
      const row = FIRST_ROW + i, has = { price: money_(vals[i][2]), redPrice: money_(vals[i][6]), broken: money_(vals[i][4]), qty: money_(vals[i][1]), red: money_(vals[i][5]) };
      if (salesLech_(t, has)) { conflicts.push({ date: String(t.date), cur: has }); return; }
      if (t.seen) {   // đặt giá cả khoảng: so TỪNG CỘT với giá người dùng đã thấy; cột bị máy khác sửa thì để nguyên, cột kia vẫn ghi
        const cols = ['price', 'redPrice'].filter(function (k, j) { const v = t[k] === undefined || t[k] === '' || t[k] === null ? null : num(t[k]); return v !== null && v !== has[k] && !t.seen.some(function (o) { return Array.isArray(o) && money_(o[j]) === has[k]; }); });
        if (cols.length) { conflicts.push({ date: String(t.date), cur: has, cols: cols }); cols.forEach(function (k) { t[k] = undefined; }); if (t.price === undefined && t.redPrice === undefined) return; }
      }
      done.push(String(t.date));
      if (t.clear === true) {   // nút Xóa ở sổ xuất hàng: xóa đơn giá (trắng, đỏ) và trứng vỡ của ngày; số lượng lấy từ tab trứng giữ nguyên
        put(i, 3, ''); put(i, 5, ''); put(i, 7, '');
        updated++; return;
      }
      const price = t.price === undefined || t.price === '' || t.price === null ? null : num(t.price);
      const redPrice = t.redPrice === undefined || t.redPrice === '' || t.redPrice === null ? null : num(t.redPrice);
      if (price !== null) { put(i, 3, price); if (!forms[i][3]) sheet.getRange(row, 4).setFormula('=B' + row + '*C' + row); }
      if (redPrice !== null) { put(i, 7, redPrice); if (!forms[i][7]) sheet.getRange(row, 8).setFormula('=F' + row + '*G' + row); }
      if ((price !== null || redPrice !== null) && !forms[i][8]) sheet.getRange(row, 9).setFormula('=D' + row + '+H' + row);
      if (t.broken !== undefined) { const b = num(t.broken); if (b !== null) put(i, 5, b || ''); }
      // Số lượng chỉ ghi khi ô là số nhập tay; ô đang lấy tự động từ tab trứng thì giữ nguyên công thức
      if (t.qty !== undefined && !forms[i][1]) { const q = num(t.qty); if (q !== null) put(i, 2, q); }
      if (t.red !== undefined && !forms[i][5]) { const q = num(t.red); if (q !== null) put(i, 6, q || ''); }
      updated++;
    });
    Object.keys(dirty).forEach(function (col) {
      const idx = Object.keys(dirty[col]).map(Number).sort(function (x, y) { return x - y; });
      let s0 = 0;
      for (let k = 1; k <= idx.length; k++) {
        if (k < idx.length && idx[k] === idx[k - 1] + 1) continue;
        const run = idx.slice(s0, k), rg = sheet.getRange(FIRST_ROW + run[0], Number(col), run.length, 1);
        rg.setValues(run.map(function (i) { return [dirty[col][i]]; }));
        if (col !== '5') rg.setNumberFormat('#,##0');   // dấu phân cách hàng nghìn như các ô cũ
        s0 = k;
      }
    });
    return out_({ ok: true, updated: updated, done: done, missing: missing, conflicts: conflicts, extra: extra });
  }

  if (action === 'periodSet' || action === 'periodClear') {
    const sh = ss.getSheetByName(SHEET_SALES);
    if (!sh) return out_({ ok: false, error: 'Không thấy tab "' + SHEET_SALES + '"' });
    const n = Math.max(0, sh.getLastRow() - FIRST_ROW + 1), tz = ss.getSpreadsheetTimeZone();
    const dv = n ? sh.getRange(FIRST_ROW, 1, n, 1).getValues() : [], rows = {};
    dv.forEach(function (x, i) { const k = dateKeyAny_(x[0], tz); if (k && !rows[k]) rows[k] = FIRST_ROW + i; });
    const colL = n ? sh.getRange(FIRST_ROW, 11, n, 3).getValues() : [];
    let row = Math.floor(Number(body.row));
    if (action === 'periodClear') {
      if (!(row >= FIRST_ROW) || row > sh.getLastRow()) return reject_('dòng không hợp lệ.');
      const lech = periodLech_(sh, row, body.old); if (lech) return lech;
      sh.getRange(row, 12, 1, 4).clearContent();
      return out_({ ok: true, row: row });
    }
    const from = String(body.from || ''), to = body.to ? String(body.to) : '';
    if (!isDate_(from) || (to && !isDate_(to))) return reject_('ngày không hợp lệ.');
    if (to && to < from) return reject_('ngày kết thúc phải sau ngày bắt đầu.');
    const today = todayVn_(), startRow = rows[from];
    if (!startRow) return reject_('không có dòng ngày ' + from.split('-').reverse().join('/') + ' trong tab XUẤT HÀNG.');
    let endRow;
    if (to) { endRow = rows[to]; if (!endRow) return reject_('không có dòng ngày ' + to.split('-').reverse().join('/') + ' trong tab XUẤT HÀNG.'); }
    else { const last = Object.keys(rows).filter(function (k) { return k <= today && k >= from; }).sort().pop(); endRow = last ? rows[last] : startRow; }
    if (!(row >= FIRST_ROW)) {   // đợt mới: dùng dòng trống đầu tiên của bảng, nếu hết thì nối thêm
      row = 0;
      for (let i = 0; i < colL.length; i++) { if (String(colL[i][1]).trim() === '' && (colL[i][2] === '' || colL[i][2] === null)) { row = FIRST_ROW + i; break; } }
      if (!row) row = sh.getLastRow() + 1;
    }
    else { const lech = periodLech_(sh, row, body.old); if (lech) return lech; }
    const pd = function (iso) { return iso.slice(8) + '/' + iso.slice(5, 7); };
    // ghi gọn: ít lệnh gọi vào Sheet nhất có thể (mỗi lệnh mất vài trăm mili giây)
    const ci = row - FIRST_ROW, oldStt = ci >= 0 && ci < colL.length ? String(colL[ci][0]).trim() : '';
    let stt = oldStt; if (stt === '') { let mx = 0; colL.forEach(function (r) { const v = Number(r[0]); if (isFinite(v) && v > mx) mx = v; }); stt = mx + 1; }
    sh.getRange(row, 11, 1, 2).setValues([[stt, pd(from) + '-' + (to ? pd(to) : '')]]);
    sh.getRange(row, 13, 1, 2).setFormulas([['=sum(B' + startRow + ':B' + endRow + ')', '=sum(I' + startRow + ':I' + endRow + ')']]);
    if (body.name !== undefined) {   // cột O: tên đợt do người dùng đặt
      if (String(sh.getRange(1, 15).getValue()).trim() === '') sh.getRange(1, 15).setValue('Tên đợt');
      sh.getRange(row, 15).setValue(lit_(cleanText_(body.name, 60)));
    }
    return out_({ ok: true, row: row });
  }

  const sheet = ss.getSheetByName(SHEET_FIN);
  if (!sheet) return out_({ ok: false, error: 'Không thấy tab "' + SHEET_FIN + '"' });
  const kind = body.kind === 'thu' ? 'thu' : (body.kind === 'chi' ? 'chi' : '');
  if (!kind) return reject_('loại phải là thu hoặc chi.');
  const cols = kind === 'chi' ? { date: 1, text: 2, amount: 3, cat: 4 } : { date: 6, text: 7, amount: 8, cat: 0 };

  // z20: ghi NHIỀU khoản chi trong MỘT yêu cầu (vd một đợt tạm chia lợi nhuận: mỗi người một phiếu) – kiểm tra hết rồi ghi một lần,
  // các dòng liền nhau; cùng mã thao tác (opId) nên gửi lại không ghi trùng. Đủ hoặc không ghi dòng nào.
  if (action === 'finAddMany') {
    if (kind !== 'chi') return reject_('chỉ ghi nhiều khoản chi.');
    const list = Array.isArray(body.rows) ? body.rows : [], tlist = Array.isArray(body.thu) ? body.thu : [];
    // z22 (tiền gửi ngân hàng): kèm tối đa 10 khoản THU trong cùng yêu cầu (vd đáo hạn: lãi + rút gốc + gửi lại) – đủ hoặc không ghi khoản nào
    if (list.length + tlist.length < 1 || list.length > 50 || tlist.length > 10) return reject_('cần 1–50 khoản.');
    const tvals = [];
    for (let i = 0; i < tlist.length; i++) {
      const x = tlist[i] || {}, date = String(x.date || ''), text = cleanText_(x.text, 200), amount = Number(x.amount);
      if (!isDate_(date)) return reject_('khoản thu ' + (i + 1) + ': ngày không hợp lệ.');
      if (!text) return reject_('khoản thu ' + (i + 1) + ': chưa có nội dung.');
      if (TG_TAG_RE_.test(text)) return reject_('khoản rút / lãi tiền gửi phải ghi bằng chức năng tất toán sổ (mở sổ ở ô Tiền gửi ngân hàng).');   // z27 (tái kiểm toán z26 P0-01)
      if (!isFinite(amount) || amount <= 0 || amount > 1e12) return reject_('khoản thu ' + (i + 1) + ': số tiền không hợp lệ.');
      tvals.push([dateCell_(date, ss), lit_(text), Math.round(amount)]);
    }
    const vals = [];
    for (let i = 0; i < list.length; i++) {
      const x = list[i] || {}, date = String(x.date || ''), text = cleanText_(x.text, 200), cat = cleanText_(x.cat, 60), amount = Number(x.amount), lua = cleanText_(x.lua, 20).toUpperCase();
      if (!isDate_(date)) return reject_('khoản ' + (i + 1) + ': ngày không hợp lệ.');
      if (!text) return reject_('khoản ' + (i + 1) + ': chưa có nội dung.');
      if (!isFinite(amount) || amount <= 0 || amount > 1e12) return reject_('khoản ' + (i + 1) + ': số tiền không hợp lệ.');
      if (lua && lua !== 'CHUNG' && !catRead_().luas.some(function (l) { return l.code === lua && l.farm === FARM_; })) return reject_('lứa "' + lua + '" không có trong danh mục của trại ' + FARM_ + '.');
      vals.push([dateCell_(date, ss), lit_(text), Math.round(amount), lit_(cat), lua]);
    }
    // z27 (tái kiểm toán z26 P1): MÃ SỔ TIỀN GỬI do máy chủ cấp dưới khoá – app gửi "[TG-NEW]", máy chủ thay bằng TG-yymmdd-n với n = số lớn nhất đã có + 1
    // (không đếm số sổ trên máy → hai máy cùng lúc / xoá sổ giữa không sinh trùng mã). App cũ gửi sẵn mã: mã đã có trong sổ thì từ chối.
    let tgId = '';
    for (let i = 0; i < vals.length; i++) {
      const t = String(vals[i][1]), m = TG_TAG_RE_.exec(t); if (!m) continue;
      if (tgId) return reject_('mỗi lần chỉ ghi một sổ tiền gửi.');
      if (WAL_ && WAL_.w) { tgId = WAL_.w.g || m[1]; vals[i][1] = t.replace('[' + m[1] + ']', '[' + tgId + ']'); continue; }   // ghi tiếp lần dở: dùng đúng mã sổ đã cấp
      const used = tgUsedIds_(sheet);
      if (m[1] === 'TG-NEW') {
        const d = String(list[i].date).replace(/-/g, '').slice(2), pre = 'TG-' + d + '-';
        let mx = 0; Object.keys(used).forEach(function (k) { if (k.indexOf(pre) === 0) { const n = Number(k.slice(pre.length)); if (n > mx) mx = n; } });
        tgId = pre + (mx + 1); vals[i][1] = t.replace('[TG-NEW]', '[' + tgId + ']');
      } else { if (used[m[1]]) return reject_('mã sổ ' + m[1] + ' đã có trong sổ thu chi – hãy tải lại app rồi ghi lại.'); tgId = m[1]; }
    }
    const put = finPut_(sheet, ss, vals, tvals, tgId);
    if (put.amb) return unsure_('Lần ghi trước bị ngắt giữa chừng và các dòng trong sổ đã thay đổi từ lúc đó.');
    return out_({ ok: true, row: put.c[0] || 0, rows: put.c, thuRows: put.d, tgId: tgId });
  }

  // z27 (tái kiểm toán z26 P0-01, P0-02): TẤT TOÁN SỔ TIỀN GỬI – thao tác riêng, đọc lại sổ DƯỚI KHOÁ:
  // • sổ đã rút gốc đủ → không ghi thêm (gửi lại / máy khác cùng bấm), chỉ bổ sung dòng lãi nếu lần trước ghi dở;
  // • ghi gốc + lãi bằng MỘT lệnh vào các dòng liền nhau còn trống → không có trạng thái "ghi gốc rồi lỗi trước khi ghi lãi";
  // • lỗi định dạng sau khi đã ghi tiền không làm báo lỗi (tiền đã vào sổ);
  // • mã sổ trùng mà khác ngân hàng / số thẻ, hoặc tổng rút vượt gốc → từ chối, yêu cầu đối chiếu.
  if (action === 'tgSettle') {
    const id = String(body.id || ''), date = String(body.date || ''), bank = cleanText_(body.bank, 60).replace(/[\[\]·]/g, ' ').trim(), start = String(body.start || '');
    const principal = Math.round(Number(body.principal)), interest = Math.round(Number(body.interest || 0));
    if (!/^TG-[0-9]{6}-[0-9]{1,4}$/.test(id)) return reject_('mã sổ không hợp lệ.');
    if (!isDate_(date) || (start && !isDate_(start))) return reject_('ngày không hợp lệ.');
    if (!bank) return reject_('chưa có tên ngân hàng.');
    if (!isFinite(principal) || principal <= 0 || principal > 1e12 || !isFinite(interest) || interest < 0 || interest > 1e11) return reject_('số tiền không hợp lệ.');
    const tag = '[' + id + ']', last = sheet.getLastRow(), n = Math.max(0, last - FIRST_ROW + 1);
    const all = n ? sheet.getRange(FIRST_ROW, 1, n, 8).getValues() : [];
    const deps = [], outs = [], lais = [];
    all.forEach(function (r, i) {
      if (String(r[1]).indexOf(tag) >= 0 && Number(r[2]) > 0) deps.push({ row: FIRST_ROW + i, text: String(r[1]), amount: Number(r[2]) });
      const t = String(r[6]); if (t.indexOf(tag) < 0 || !(Number(r[7]) > 0)) return;
      (/^\s*l[ãa]i/i.test(t) ? lais : outs).push({ row: FIRST_ROW + i, text: t, amount: Number(r[7]) });
    });
    if (!deps.length) return reject_('không thấy khoản gửi của sổ ' + id + ' trong sổ thu chi – hãy tải lại app.');
    const who0 = function (t) { return t.replace(/·.*$/, '').replace(tag, '').replace(/\s+/g, ' ').trim().toLowerCase(); };
    if (deps.some(function (d) { return who0(d.text) !== who0(deps[0].text); })) return out_({ ok: false, conflict: 1, error: 'Mã sổ ' + id + ' đang dùng cho nhiều sổ khác nhau (khác ngân hàng / số thẻ) – cần đối chiếu với chứng từ ngân hàng trước khi tất toán.' });
    const dep = deps.reduce(function (a, d) { return a + d.amount; }, 0), got = outs.reduce(function (a, d) { return a + d.amount; }, 0);
    if (got > dep) return out_({ ok: false, conflict: 1, error: 'Sổ ' + id + ' đã ghi rút ' + got + ' đ, vượt tiền gốc ' + dep + ' đ – cần đối chiếu.' });
    const need = [];
    if (got >= dep) {   // đã tất toán trước đó
      if (interest > 0 && !lais.length) need.push('lai');   // lần trước ghi dở (có gốc, thiếu lãi) → chỉ bổ sung lãi
      else return out_({ ok: true, already: 1, rows: outs.concat(lais).map(function (x) { return x.row; }), principal: got, interest: lais.reduce(function (a, d) { return a + d.amount; }, 0) });
    } else {
      if (principal !== dep - got) return out_({ ok: false, conflict: 1, error: 'Số dư sổ trên máy chủ là ' + (dep - got) + ' đ, khác số app gửi (' + principal + ' đ) – hãy tải lại app.' });
      need.push('goc'); if (interest > 0 && !lais.length) need.push('lai');
    }
    const ds = start ? start.split('-').reverse().join('/') : '';
    const rowsV = need.map(function (k) { return k === 'goc' ? [dateCell_(date, ss), lit_('Rút tiền gửi ' + bank + ' về – tiền gốc ' + tag), dep - got]
      : [dateCell_(date, ss), lit_('Lãi tiền gửi tiết kiệm ' + bank + ' (tổng lãi khi rút về' + (ds ? ', gửi từ ' + ds : '') + ') ' + tag), interest]; });
    let r0 = lastRowOf_(sheet, [6, 7, 8]) + 1;
    for (let k = 0; k < 500; k++) {   // vùng trống liền nhau, không có ghi chú mã bán gà loại
      const notes = sheet.getRange(r0, 7, rowsV.length, 1).getNotes(); let bad = -1;
      for (let j = 0; j < notes.length; j++) if (String(notes[j][0] || '').trim().indexOf(CULL_NOTE) === 0) bad = j;
      if (bad < 0) break; r0 += bad + 1;
    }
    sheet.getRange(r0, 6, rowsV.length, 3).setValues(rowsV);
    try { sheet.getRange(r0, 6, rowsV.length, 3).setNumberFormats(rowsV.map(function () { return ['dd/MM/yyyy', 'General', '#,##0']; })); } catch (e) { /* định dạng lỗi không ảnh hưởng tiền đã ghi */ }
    return out_({ ok: true, rows: rowsV.map(function (_, i) { return r0 + i; }), wrote: need, principal: need.indexOf('goc') >= 0 ? dep - got : got, interest: need.indexOf('lai') >= 0 ? interest : 0 });
  }

  if (action === 'finAdd' || action === 'finEdit') {
    const date = String(body.date || '');
    const text = cleanText_(body.text, 200), cat = cleanText_(body.cat, 60), amount = Number(body.amount);
    if (!isDate_(date)) return reject_('ngày không hợp lệ.');
    if (!text) return reject_('chưa có nội dung.');
    if (!isFinite(amount) || amount <= 0 || amount > 1e12) return reject_('số tiền không hợp lệ.');
    // z27 (tái kiểm toán z26): mã sổ tiền gửi [TG-…] chỉ do chức năng gửi / tất toán sổ ghi – không thêm hay đổi mã qua sửa tay từng dòng
    const tgM = TG_TAG_RE_.exec(text);
    if (tgM && action === 'finAdd') return reject_('khoản gửi / rút tiền gửi phải ghi bằng ô Tiền gửi ngân hàng (gửi mới hoặc tất toán sổ).');
    if (action === 'finEdit') {
      const r0 = Math.floor(Number(body.row)), oldM = r0 >= FIRST_ROW && r0 <= sheet.getLastRow() ? TG_TAG_RE_.exec(String(sheet.getRange(r0, cols.text).getValue())) : null;
      if ((tgM ? tgM[1] : '') !== (oldM ? oldM[1] : '')) return reject_('không được thêm, bỏ hay đổi mã sổ tiền gửi [TG-…] khi sửa dòng – mã sổ phải giữ nguyên.');
    }
    // Kiểm tra HẾT trước khi ghi (không ghi một phần rồi mới báo lỗi). Cột E (lứa): '' = tự theo ngày, CHUNG, hoặc mã lứa CỦA TRẠI NÀY.
    const setLua = kind === 'chi' && (body.lua !== undefined || action === 'finAdd');
    const lua = setLua ? cleanText_(body.lua, 20).toUpperCase() : '';
    if (setLua && lua && lua !== 'CHUNG' && !catRead_().luas.some(function (x) { return x.code === lua && x.farm === FARM_; })) return reject_('lứa "' + lua + '" không có trong danh mục của trại ' + FARM_ + '.');
    if (action === 'finAdd') {
      const one = [dateCell_(date, ss), lit_(text), Math.round(amount)], put = kind === 'chi' ? finPut_(sheet, ss, [one.concat([lit_(cat), lua])], []) : finPut_(sheet, ss, [], [one]);
      if (put.amb) return unsure_('Lần ghi trước bị ngắt giữa chừng và các dòng trong sổ đã thay đổi từ lúc đó.');
      return out_({ ok: true, row: put.c[0] || put.d[0] });
    }
    let row;
    {
      row = Math.floor(Number(body.row));
      if (!(row >= FIRST_ROW) || row > sheet.getLastRow()) return reject_('dòng không hợp lệ.');
      if (sheet.getRange(row, cols.amount).getFormula()) return reject_('ô tiền của dòng này là công thức, hãy sửa trực tiếp trong Sheet.');
      const moved = finRowMoved_(sheet, row, cols, body.old, ss); if (moved) return reject_(moved);
      const lk = cullLocked_(sheet, row, kind); if (lk) return reject_(lk);
    }
    if (setLua && !String(sheet.getRange(2, 5).getValue() || '').trim()) sheet.getRange(2, 5).setValue('Lứa');
    // ghi cả dòng bằng 2 lệnh (giá trị + định dạng) thay vì 5–6 lệnh riêng lẻ: nhanh hơn rõ rệt
    // ghi cả dòng (A–E với khoản chi có lứa) bằng MỘT lệnh setValues + định dạng
    const w = kind === 'chi' ? (setLua ? 5 : 4) : 3, rng = sheet.getRange(row, cols.date, 1, w);
    const vals = kind === 'chi' ? [dateCell_(date, ss), lit_(text), Math.round(amount), lit_(cat)] : [dateCell_(date, ss), lit_(text), Math.round(amount)];
    if (w === 5) vals.push(lua);
    rng.setValues([vals]);
    fmtSafe_(rng, [kind === 'chi' ? ['dd/MM/yyyy', 'General', '#,##0', 'General'].concat(w === 5 ? ['@'] : []) : ['dd/MM/yyyy', 'General', '#,##0']]);
    return out_({ ok: true, row: row });
  }

  if (action === 'finClear') {   // chỉ xóa nội dung ô, KHÔNG xóa hàng (các công thức góp vốn tham chiếu theo số dòng)
    const row = Math.floor(Number(body.row));
    if (!(row >= FIRST_ROW) || row > sheet.getLastRow()) return reject_('dòng không hợp lệ.');
    if (sheet.getRange(row, cols.amount).getFormula()) return reject_('ô tiền của dòng này là công thức, hãy sửa trực tiếp trong Sheet.');
    const moved = finRowMoved_(sheet, row, cols, body.old, ss); if (moved) return reject_(moved);
    const lk = cullLocked_(sheet, row, kind); if (lk) return reject_(lk);
    const w = kind === 'chi' ? 5 : 3;   // chi: xoá cả cột E (lứa)
    sheet.getRange(row, cols.date, 1, w).clearContent();
    return out_({ ok: true, row: row });
  }
  return reject_('thao tác không hợp lệ.');
}

// Tiền đã vào sổ rồi: lỗi định dạng ô không được làm báo "chưa ghi" (người dùng sẽ ghi lại thành trùng)
function fmtSafe_(rng, f) { try { rng.setNumberFormats(f); } catch (e) { /* giữ định dạng cũ */ } }
const TG_TAG_RE_ = /\[(TG-[\w-]+)\]/;
function tgUsedIds_(sheet) {   // mọi mã sổ [TG-…] đã có ở cột nội dung chi (B) và thu (G)
  const n = Math.max(0, sheet.getLastRow() - FIRST_ROW + 1), out = {};
  if (!n) return out;
  sheet.getRange(FIRST_ROW, 1, n, 7).getValues().forEach(function (r) { [r[1], r[6]].forEach(function (t) { const m = /\[(TG-[\w-]+)\]/g; let x; while ((x = m.exec(String(t)))) out[x[1]] = 1; }); });
  return out;
}
// z21 (tái kiểm toán z20 P0-01): khoản thu bán gà loại ĐANG liên kết với lứa (ô G có ghi chú "TT2-GD:<mã>") chỉ được sửa / xoá
// từ danh mục lứa (Menu → Trại & Lứa) – để mã cột Q tab LỨA và ghi chú G luôn đi cùng nhau. Sửa / xoá thẳng trong Sổ thu chi bị chặn.
function cullLocked_(sheet, row, kind) {
  if (kind !== 'thu') return '';
  const note = String(sheet.getRange(row, 7).getNotes()[0][0] || '').trim();
  if (note.indexOf(CULL_NOTE) !== 0) return '';
  const m = /^BGL-(.+)-[0-9a-f]{10}$/i.exec(note.slice(CULL_NOTE.length).trim()), code = m ? m[1] : '';
  return 'đây là khoản bán gà loại' + (code ? ' của lứa ' + code : '') + ' (liên kết với danh mục lứa) – hãy sửa / xoá ở Menu → Trại & Lứa, mở lứa đó rồi sửa tiền bán gà loại (để trống = bỏ khoản thu).';
}
// Dòng ghi mới cho khoản thu: bỏ qua dòng trống còn sót ghi chú mã bán gà loại (không tự xoá ghi chú cũ – để đối chiếu)
function cullFreeRow_(sheet, row) {
  for (let k = 0; k < 500; k++) {
    if (String(sheet.getRange(row, 7).getNotes()[0][0] || '').trim().indexOf(CULL_NOTE) !== 0) return row;
    row++;
  }
  return row;
}
// App gửi kèm khoản cũ (ngày, nội dung, số tiền) khi sửa/xoá theo số dòng. Dòng trong Sheet đã khác (bị chèn, sắp xếp,
// người khác vừa sửa) thì từ chối để không ghi nhầm sang khoản khác. App cũ không gửi thì bỏ qua kiểm tra.
// B07: sửa / xoá một dòng BẮT BUỘC kèm nội dung cũ đầy đủ (ngày, nội dung, số tiền, và mục với khoản chi); kiểm tra dưới khoá ghi.
// Hai dòng giống hệt nhau (cùng ngày, nội dung, tiền, mục) thì sửa dòng nào cũng cho cùng một kết quả trong sổ.
// Xuất hàng, hai máy cùng sửa một ngày: t.old = (các) bản số người dùng đã thấy lúc mở ô sửa. Sổ đang có số khác hẳn và khác cả số sắp ghi
// → không ghi, trả số đang có để app hỏi. App cũ / đặt giá cho cả khoảng ngày không gửi old → ghi như trước.
function salesLech_(t, has) {
  if (!Array.isArray(t.old) || !t.old.length) return false;
  const keys = ['price', 'redPrice', 'broken'].concat(t.qty !== undefined ? ['qty'] : [], t.red !== undefined ? ['red'] : []);
  if (t.old.some(function (o) { return keys.every(function (k) { return money_(o[k]) === has[k]; }); })) return false;
  return !keys.every(function (k) { const v = t.clear === true ? 0 : t[k]; return v === undefined || v === '' || v === null ? true : money_(v) === has[k]; });
}
// Đợt xuất hàng: dòng phải còn đúng ngày + tên đợt như lúc người dùng mở
function periodLech_(sh, row, old) {
  if (!old || typeof old !== 'object') return null;
  const v = sh.getRange(row, 12, 1, 4).getDisplayValues()[0], n = function (x) { return String(x == null ? '' : x).trim(); };
  if (n(v[0]) === n(old.label) && n(v[3]) === n(old.name)) return null;
  return out_({ ok: false, stale: 1, error: n(v[0]) ? 'đợt này đã thay đổi ở máy khác, đang là ' + n(v[0]) + (n(v[3]) ? ' · ' + n(v[3]) : '') + '. Chưa ghi gì; app đã tải lại số mới.' : 'đợt này đã thay đổi: máy khác vừa xoá. Chưa ghi gì; app đã tải lại số mới.' });
}
function finRowMoved_(sheet, row, cols, old, ss) {
  const reload = 'App đang dùng bản cũ hoặc thiếu thông tin dòng cần sửa. Hãy tải lại app rồi mở lại khoản cần sửa.';
  if (!old || typeof old !== 'object' || old.text === undefined || old.amount === undefined || old.date === undefined || (cols.cat && old.cat === undefined)) return reload;
  const w = cols.cat ? 5 : 3, v = sheet.getRange(row, cols.date, 1, w).getValues()[0], tz = ss.getSpreadsheetTimeZone();
  const norm = function (t) { return String(t == null ? '' : t).replace(/\s+/g, ' ').trim().toLowerCase(); };
  const sameDate = (dateKeyAny_(v[0], tz) || '') === String(old.date || '') || (!old.date && !dateKeyAny_(v[0], tz));
  const sameText = norm(v[1]) === norm(old.text);
  const sameAmt = Math.round(Number(v[2]) || 0) === Math.round(Number(old.amount) || 0);
  const sameCat = !cols.cat || norm(v[3]) === norm(old.cat);
  const sameLua = !cols.cat || old.lua === undefined || norm(v[4]) === norm(old.lua);   // V2: so cả cột E (lứa) – người khác vừa đổi lứa thì không ghi đè
  return sameDate && sameText && sameAmt && sameCat && sameLua ? '' : 'dòng này trong Sheet đã thay đổi (có thể do chèn/sắp xếp dòng hoặc người khác vừa sửa). App đã tải lại số liệu, hãy mở lại khoản cần sửa.';
}

// Kiểm tra máy chủ (Menu → Đăng nhập → "Kiểm tra máy chủ", chỉ quản trị): đo từng bước để biết chỗ nào chậm
function diag_(who) {
  if (who.role !== 'admin') return out_({ ok: false, error: 'Chỉ quản trị / quản lý mới kiểm tra được máy chủ.' });
  const t = [], mark = function (name, f) { const a = Date.now(); let v = ''; try { v = f(); } catch (e) { v = 'LỖI: ' + (e && e.message || e); } t.push({ b: name, ms: Date.now() - a, v: v }); return v; };
  mark('Bắt đầu xử lý (sau khi nạp code + kiểm tra mật khẩu)', function () { return (Date.now() - T0_) + ' ms'; });
  mark('Ghi nhật ký đăng nhập đang chờ', function () { const n = accRead_(PropertiesService.getScriptProperties()).length; accFlush_(); return n + ' dòng'; });
  mark('Mở Sheet V1 (chép V2 → V1)', function () { return 'OK – ' + v1sOpen_().getName(); });
  mark('Lần chép sang V1 gần nhất', function () { const x = JSON.parse(PropertiesService.getScriptProperties().getProperty('v1syncLast') || 'null'); return x ? Utilities.formatDate(new Date(x.at), 'Asia/Ho_Chi_Minh', 'dd/MM HH:mm') + ' · ' + x.what + ' · ' + (x.ok ? 'xong ' + x.n : 'LỖI') + (x.ms ? ' · ' + Math.round(x.ms / 100) / 10 + ' giây' : '') + (x.log && x.log.length ? ' · ' + x.log.join(' | ') : '') : 'chưa chạy lần nào' + (v1sOn_() ? '' : ' (đang tắt)'); });
  const ss = mark('Mở Google Sheet', function () { return SpreadsheetApp.getActiveSpreadsheet(); });
  if (ss && ss.getSheets) {
    t[t.length - 1].v = 'OK';
    mark('Các tab (số dòng có dữ liệu / tổng số dòng)', function () { return ss.getSheets().map(function (sh) { return sh.getName() + ': ' + sh.getLastRow() + '/' + sh.getMaxRows() + ' dòng, ' + sh.getLastColumn() + ' cột'; }).join(' · '); });
    const sh = ss.getSheetByName(SHEET_NAME);
    if (sh) {
      const n = Math.max(0, sh.getLastRow() - FIRST_ROW + 1);
      mark('Đọc tab Trang trại (cột A..N, ' + n + ' dòng)', function () { return n ? sh.getRange(FIRST_ROW, 1, n, COL.by).getValues().length + ' dòng' : 'trống'; });
      mark('Dựng sổ Trang trại (không dùng bộ nhớ đệm)', function () { const r = listRaw_(ss, sh, true); return r.count + ' dòng, ' + r.keys.filter(Boolean).length + ' ngày'; });
    }
    const fs = ss.getSheetByName(SHEET_FIN);
    if (fs) mark('Đọc tab Thu chi', function () { return fs.getRange(FIRST_ROW, 1, Math.max(1, fs.getLastRow() - FIRST_ROW + 1), 12).getValues().length + ' dòng'; });
  }
  mark('Script Properties', function () { const p = PropertiesService.getScriptProperties().getProperties(), k = Object.keys(p); return k.length + ' khoá, ' + Math.round(k.reduce(function (a, x) { return a + x.length + String(p[x]).length; }, 0) / 1024) + ' KB / 500 KB'; });
  mark('Bộ nhớ đệm', function () { const c = CacheService.getScriptCache(), g = genRead_(); return 'đời: chung ' + g.gen + ' · Trang trại ' + g.genF + ' · Thu chi ' + g.genS + ' · Xét nghiệm ' + g.genL + (c.get('listBusy@' + FARM_) ? ' · đang dựng sổ Trang trại' : '') + (cacheGet_('listRawLast', '') ? ' · có bản Trang trại gần nhất' : ' · CHƯA có bản Trang trại nào'); });
  mark('Số lần nhập sai mật khẩu (15 phút)', function () { return String(CacheService.getScriptCache().get('fail:*') || 0); });
  return out_({ ok: true, srv: SERVER_VERSION, total: Date.now() - T0_, steps: t });
}

// Nhật ký đăng nhập ghi theo LÔ: mỗi lần đăng nhập chỉ thêm vào hàng đợi (Script Properties, khoá DocumentLock riêng
// nên không phải chờ các thao tác ghi số liệu) → đăng nhập KHÔNG phải mở Google Sheet. Đủ 40 dòng, hoặc khi quản trị mở
// Nhật ký đăng nhập / Kiểm tra máy chủ / khi máy chủ đọc Sheet để dựng sổ, thì ghi cả lô vào tab bằng MỘT lệnh.
const ACC_Q = 'accQ';
function accLock_() { try { const l = LockService.getDocumentLock && LockService.getDocumentLock(); return l && l.tryLock(3000) ? l : null; } catch (e) { return null; } }
function accRead_(p) { try { const q = JSON.parse(p.getProperty(ACC_Q) || '[]'); return Array.isArray(q) ? q : []; } catch (e) { return []; } }
function accWrite_(rows) {
  if (!rows || !rows.length) return;
  const sh = accessSheet_(SpreadsheetApp.getActiveSpreadsheet());
  sh.getRange(sh.getLastRow() + 1, 1, rows.length, 6).setValues(rows);
  if (sh.getLastRow() > 3000) sh.deleteRows(2, 1000);   // giữ tối đa ~2000 dòng gần nhất
}
function accQueue_(row) {
  const lk = accLock_(); if (!lk) return false;
  try {
    const p = PropertiesService.getScriptProperties(), q = accRead_(p); q.push(row);
    if (q.length >= 40 || JSON.stringify(q).length > 7000) { try { accWrite_(q); p.deleteProperty(ACC_Q); return true; } catch (e) { /* ghi lô lỗi: giữ lại trong hàng đợi */ } }
    p.setProperty(ACC_Q, JSON.stringify(q.slice(-60)));
    return true;
  } catch (e) { return false; } finally { lk.releaseLock(); }
}
function accFlush_() {
  const lk = accLock_(); if (!lk) return;
  try { const p = PropertiesService.getScriptProperties(), q = accRead_(p); if (q.length) { accWrite_(q); p.deleteProperty(ACC_Q); } } catch (e) { /* lần sau ghi */ } finally { lk.releaseLock(); }
}

// ===== Nhật ký đăng nhập (chỉ quản trị xem được trong app; nằm ở tab "NHẬT KÝ ĐĂNG NHẬP") =====
const ACCESS_SHEET = 'NHẬT KÝ ĐĂNG NHẬP';
const ROLE_VN = { admin: 'Quản trị', viewer: 'Chỉ xem', entry: 'Nhập liệu' };
function accessSheet_(ss) {
  let sh = ss.getSheetByName(ACCESS_SHEET);
  if (!sh) {
    sh = ss.insertSheet(ACCESS_SHEET);
    sh.getRange(1, 1, 2000, 1).setNumberFormat('@');   // cột thời gian giữ nguyên dạng chữ, không bị Sheet đổi theo múi giờ/ngôn ngữ
    sh.getRange(1, 1, 1, 6).setValues([['Thời gian', 'Tên', 'Vai trò', 'Hoạt động', 'Thiết bị', 'Mã thiết bị']]).setFontWeight('bold');
    sh.setFrozenRows(1); sh.setColumnWidth(1, 150);
  }
  return sh;
}
// kind: 'Đăng nhập' | 'Đăng nhập sai mã' | 'Truy cập'. throttleSec > 0: mỗi thiết bị chỉ ghi 1 lần trong khoảng đó (tránh ghi mỗi lần app tự làm mới)
function logAccess_(who, kind, body, throttleSec) {
  try {
    const dev = lit_(cleanText_(body && body.dev, 60)), did = lit_(cleanText_(body && body.did, 16));
    if (throttleSec) {
      try {
        const c = CacheService.getScriptCache(), k = 'acc:' + (who ? who.name : '?') + ':' + did + ':' + kind;
        if (c.get(k)) return;
        c.put(k, '1', throttleSec);
      } catch (e) { /* không dùng được bộ nhớ đệm thì cứ ghi */ }
    }
    const row = [Utilities.formatDate(new Date(), TZ_VN, 'dd/MM/yyyy HH:mm:ss'), who ? lit_(who.name) : '(không rõ)', who ? (who.mgr ? 'Quản lý' : (ROLE_VN[who.role] || '')) : '', kind, dev, did];
    if (!accQueue_(row)) accWrite_([row]);   // không xếp hàng được thì ghi thẳng như trước
    if (kind === 'Đăng nhập' && who) { try { CacheService.getScriptCache().put('acc:' + who.name + ':' + did + ':Truy cập', '1', 1800); } catch (e) { /* bỏ qua */ } }   // vừa đăng nhập thì chưa ghi thêm 'Truy cập'
  } catch (e) { /* ghi nhật ký lỗi thì bỏ qua, không được làm hỏng đăng nhập */ }
}

// Chống dò mật khẩu (B08):
// - mỗi máy (mã máy did) nhập sai 8 lần / 15 phút → khoá máy đó 15 phút;
// - TOÀN HỆ THỐNG sai ≥ 20 lần / 15 phút → chỉ các máy ĐÃ TỪNG đăng nhập đúng (danh sách okDids) mới được thử mật khẩu,
//   máy lạ / đổi mã máy liên tục bị chặn 15 phút → không né được giới hạn bằng cách đổi did, mà chủ trại vẫn vào được bằng máy quen;
// - từ lần sai thứ 10 trên toàn hệ thống, mỗi lần sai chờ thêm 1,5 giây (làm chậm dò hàng loạt).
const FAIL_MAX = 8, FAIL_SEC = 900, FAIL_G_SLOW = 10, FAIL_G_LOCK = 20, OK_DIDS = 'okDids';
function didOf_(body) { return cleanText_(body && body.did, 16); }
function failKey_(body) { return 'fail:' + didOf_(body); }
function failCount_(body) { try { return Number(CacheService.getScriptCache().get(failKey_(body))) || 0; } catch (e) { return 0; } }
function failGlobal_() { try { return Number(CacheService.getScriptCache().get('fail:*')) || 0; } catch (e) { return 0; } }
function okDids_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty(OK_DIDS) || '[]'); } catch (e) { return []; } }
function knownDid_(body) { const d = didOf_(body); return !!d && d !== 'khong-luu' && okDids_().indexOf(d) >= 0; }
function okDidAdd_(body) {
  const d = didOf_(body); if (!d || d === 'khong-luu') return;
  try { const l = okDids_(); if (l.indexOf(d) >= 0) return; l.push(d); PropertiesService.getScriptProperties().setProperty(OK_DIDS, JSON.stringify(l.slice(-200))); } catch (e) { /* bỏ qua */ }
}
function failAdd_(body) {
  try {
    const c = CacheService.getScriptCache(), k = failKey_(body); c.put(k, String((Number(c.get(k)) || 0) + 1), FAIL_SEC);
    const g = (Number(c.get('fail:*')) || 0) + 1; c.put('fail:*', String(g), FAIL_SEC);
    if (g >= FAIL_G_SLOW) Utilities.sleep(1500);
  } catch (e) { /* không có bộ nhớ đệm thì bỏ qua */ }
}
// Chống ghi trùng (A03 + B06): app gửi mã thao tác (opId) riêng cho mỗi ý định ghi. Máy chủ lưu BỀN VỮNG (tab "NHẬT KÝ GHI",
// kèm bộ đệm 6 giờ cho nhanh): mã, người, thao tác, mã băm nội dung, kết quả. Gửi lại cùng mã + cùng người + cùng nội dung
// → trả kết quả cũ, không ghi lần nữa (kể cả khi bộ đệm đã mất, hết giờ sau khi đã ghi, tải lại trang).
// Cùng mã mà khác người / thao tác / nội dung → từ chối (conflict), không ghi.
let lastOut_ = null;
const OPLOG_SHEET = 'NHẬT KÝ GHI', OPLOG_KEEP = 6000;
function opHash_(action, body) {
  const skip = { token: 1, opId: 1, dev: 1, did: 1, fresh: 1, v1bg: 1, wv: 1 };
  const norm = function (v) {
    if (Array.isArray(v)) return v.map(norm);
    if (v && typeof v === 'object') { const o = {}; Object.keys(v).sort().forEach(function (k) { o[k] = k === 'b64' ? String(v[k]).length : norm(v[k]); }); return o; }   // tệp phiếu gốc: so theo mã SHA-256 + độ dài, không băm cả tệp
    return v;
  };
  const o = {}; Object.keys(body || {}).sort().forEach(function (k) { if (!skip[k]) o[k] = norm(body[k]); });
  o.action = action;
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify(o), Utilities.Charset.UTF_8));
}
function opSheet_(ss, make) {
  let sh = ss.getSheetByName(OPLOG_SHEET);
  if (!sh && make) {
    sh = ss.insertSheet(OPLOG_SHEET);
    sh.getRange(1, 1, 1, 6).setValues([['Thời gian', 'Mã thao tác', 'Mã người', 'Thao tác', 'Mã nội dung', 'Kết quả (JSON)']]);
    try { sh.getRange(1, 1, 1, 6).setFontWeight('bold'); sh.setFrozenRows(1); sh.hideSheet(); } catch (e) { /* bỏ qua */ }
  }
  return sh;
}
// null = chắc chắn không có trong nhật ký; { err: 1 } = không đọc được nhật ký (khác hẳn 'không có': lúc đó không được ghi)
function opGet_(id) {
  if (!id) return null;
  try { const v = CacheService.getScriptCache().get('op2:' + id); if (v) return JSON.parse(v); } catch (e) { /* đọc tiếp trong tab */ }
  try {
    const sh = opSheet_(SpreadsheetApp.getActiveSpreadsheet(), false); if (!sh) return null;
    const last = sh.getLastRow(); if (last < 2) return null;
    const pick = function (x) { return { u: String(x[2]), a: String(x[3]), h: String(x[4]), out: JSON.parse(String(x[5]) || '{}') }; };
    const col = sh.getRange(2, 2, last - 1, 1);
    if (typeof col.createTextFinder === 'function') {   // Google Sheet: tìm nhanh, không đọc cả tab
      const c = col.createTextFinder(id).matchEntireCell(true).findNext();
      return c ? pick(sh.getRange(c.getRow(), 1, 1, 6).getValues()[0]) : null;
    }
    const v = sh.getRange(2, 1, last - 1, 6).getValues();
    for (let i = v.length - 1; i >= 0; i--) if (String(v[i][1]) === id) return pick(v[i]);
  } catch (e) { return { err: 1 }; }
  return null;
}
// Nhật ký chỉ giữ OPLOG_KEEP dòng gần nhất. 'opCut' = giờ của dòng mới nhất đã bị dọn: thao tác TẠO trước giờ đó mà không thấy trong nhật ký
// thì không biết đã ghi hay chưa. App đặt giờ tạo vào mã thao tác ('op' + 8 ký tự giờ hệ 36 + phần ngẫu nhiên). Chừa 1 ngày vì đồng hồ máy có thể lệch.
function opTooOld_(id) {
  const cut = Number(PropertiesService.getScriptProperties().getProperty('opCut')) || 0; if (!cut) return false;
  const m = /^op([0-9a-z]{8})/.exec(id), t = m ? parseInt(m[1], 36) : 0;
  return !(t > 1.5e12 && t < Date.now() + 864e5) || t < cut + 864e5;
}
function unsure_(why) { return out_({ ok: false, unsure: 1, error: why + ' CHƯA ghi thêm gì. Hãy mở sổ xem khoản này đã có chưa.' }); }
// ----- Ghi thu / chi: ghi "ý định" trước, ghi sổ sau -----
// Thu nằm ở cột F:H, chi ở A:E, hai chỗ trống khác nhau nên không ghi được bằng một lệnh. Trước khi ghi, máy chủ cất vào Script Properties
// mã thao tác + các dòng SẼ ghi; ghi xong và lưu nhật ký xong mới xoá. Lần gửi lại thấy ý định còn đó thì đọc lại đúng các dòng ấy, chỉ ghi phần thiếu.
let WAL_ = null;   // { id, u, h, w: ý định của lần trước còn dở } của yêu cầu đang xử lý
function walRead_() { const v = PropertiesService.getScriptProperties().getProperty(fk_('finWal')); const l = v ? JSON.parse(v) : []; return Array.isArray(l) ? l : []; }
function walSave_(l) { const p = PropertiesService.getScriptProperties(); if (l.length) p.setProperty(fk_('finWal'), JSON.stringify(l)); else p.deleteProperty(fk_('finWal')); }
function walPut_(e) {
  const l = walRead_().filter(function (x) { return x.id !== e.id; }).concat(e);
  while (JSON.stringify(l).length > 8500 && l.length > 1) {   // mỗi khoá tối đa 9 KB: ý định cũ nhất chuyển sang nhật ký, gửi lại thì phải đối soát
    const o = l.shift(); if (!opPut_(o.id, { u: o.u, a: o.a, h: o.h, out: { ok: false, unsure: 1 } }, true)) throw new Error('Không lưu được nhật ký ghi.');
  }
  walSave_(l);
}
function walDel_(ids) { try { const l = walRead_(), k = l.filter(function (x) { return ids.indexOf(x.id) < 0; }); if (k.length !== l.length) walSave_(k); } catch (e) { /* còn sót thì lần gửi lại tự nhận ra */ } }
// Tìm ý định còn dở: đúng mã; hoặc app bản cũ (không gửi wv) đã bỏ mã cũ, nay gửi lại đúng nội dung đó bằng mã mới trong vòng 24 giờ
function walFind_(id, u, a, h, exact) {
  const l = walRead_();
  return l.filter(function (x) { return x.id === id && x.u === u && x.a === a && x.h === h; })[0] || (exact ? null : l.filter(function (x) { return x.u === u && x.a === a && x.h === h && Date.now() - x.t < 864e5; })[0]) || null;
}
// chi: [[ngày, nội dung, tiền, mục, lứa]], thu: [[ngày, nội dung, tiền]] (đã kiểm tra). Trả { c: dòng chi, d: dòng thu } hoặc { amb: 1 } khi không rõ khoản nào đã ghi
function finPut_(sheet, ss, chi, thu, tgId) {
  const tz = ss.getSpreadsheetTimeZone(), old = WAL_ && WAL_.w, end = sheet.getLastRow(), v = end >= FIRST_ROW ? sheet.getRange(FIRST_ROW, 1, end - FIRST_ROW + 1, 8).getValues() : [];
  const none = function (x) { return x === '' || x === null || x === undefined; };
  const tx = function (x) { return String(x == null ? '' : x).replace(/^'/, '').replace(/\s+/g, ' ').trim(); };
  const head = function (day, amt) { return (dateKeyAny_(day, tz) || '') + '|' + money_(amt); };
  // o: cột đầu của bảng (0 = chi, 5 = thu); was: ý định lần trước { rows, n }. n[i] = số dòng giống hệt khoản i đã có sẵn trong sổ trước lần ghi đầu
  const plan = function (items, o, was) {
    const rows = items.map(function () { return 0; }), mine = {}; let amb = false, last = FIRST_ROW - 1;
    v.forEach(function (x, k) { if (!none(x[o]) || !none(x[o + 1]) || !none(x[o + 2])) last = FIRST_ROW + k; });
    if (was) items.forEach(function (it, i) {
      const r = was.rows[i], x = v[r - FIRST_ROW]; if (!x || (none(x[o]) && none(x[o + 1]) && none(x[o + 2])) || head(x[o], x[o + 2]) !== head(it[0], it[2])) return;   // còn trống, hoặc khoản khác đã dùng dòng này
      if (tx(x[o + 1]) === tx(it[1]) || typeof x[o + 1] !== 'string') { rows[i] = r; mine[r] = 1; } else amb = true;
    });
    const n = items.map(function (it) { const h = head(it[0], it[2]), t = tx(it[1]); return v.filter(function (x, k) { return !mine[FIRST_ROW + k] && tx(x[o + 1]) === t && head(x[o], x[o + 2]) === h; }).length; });
    if (was) items.forEach(function (it, i) { if (!rows[i] && n[i] > (was.n[i] || 0)) amb = true; });   // có thêm dòng giống hệt ở chỗ khác: có thể ai đó đã chèn / sắp xếp lại dòng
    return { rows: rows, n: was ? was.n : n, last: last, amb: amb, need: items.map(function (_, i) { return i; }).filter(function (i) { return !rows[i]; }) };
  };
  const C = plan(chi, 0, old ? { rows: old.c, n: old.nc || [] } : null), D = plan(thu, 5, old ? { rows: old.d, n: old.nd || [] } : null);
  if (C.amb || D.amb) return { amb: 1 };
  const c = C.rows, d = D.rows, needC = C.need, needD = D.need;
  needD.forEach(function (i) { D.last = d[i] = cullFreeRow_(sheet, D.last + 1); });   // bỏ qua dòng còn sót ghi chú mã bán gà loại
  needC.forEach(function (i, k) { c[i] = C.last + 1 + k; });
  if (WAL_ && WAL_.id) {
    const e = { id: old ? old.id : WAL_.id, u: WAL_.u, a: WAL_.a, h: WAL_.h, t: old ? old.t : Date.now(), c: c, d: d, g: tgId || '' };
    if (C.n.some(Boolean)) e.nc = C.n; if (D.n.some(Boolean)) e.nd = D.n; walPut_(e);
  }
  for (let s = 0; s < needD.length;) {   // các dòng liền nhau: một lệnh ghi
    let e = s + 1; while (e < needD.length && d[needD[e]] === d[needD[e - 1]] + 1) e++;
    const g = sheet.getRange(d[needD[s]], 6, e - s, 3), run = needD.slice(s, e);
    if (d[run[0]] > FIRST_ROW) { try { sheet.getRange(d[run[0]] - 1, 6, 1, 3).copyTo(g, SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false); } catch (x) { /* định dạng mặc định */ } }
    g.setValues(run.map(function (i) { return thu[i]; })); fmtSafe_(g, run.map(function () { return ['dd/MM/yyyy', 'General', '#,##0']; }));
    s = e;
  }
  if (needC.length) {
    const r = c[needC[0]], n = needC.length;
    if (r > FIRST_ROW) { try { sheet.getRange(r - 1, 1, 1, 4).copyTo(sheet.getRange(r, 1, n, 4), SpreadsheetApp.CopyPasteType.PASTE_FORMAT, false); } catch (x) { /* định dạng mặc định */ } }
    if (!String(sheet.getRange(2, 5).getValue() || '').trim()) sheet.getRange(2, 5).setValue('Lứa');
    const g = sheet.getRange(r, 1, n, 5);
    g.setValues(needC.map(function (i) { return chi[i]; })); fmtSafe_(g, needC.map(function () { return ['dd/MM/yyyy', 'General', '#,##0', 'General', '@']; }));
  }
  return { c: c, d: d };
}
function opPut_(id, rec, any) {   // trả true khi đã lưu bền vững vào tab
  if (!id || !rec || !rec.out || (!rec.out.ok && !any)) return false;   // chỉ lưu thao tác ĐÃ GHI thành công (bị từ chối thì gửi lại được kiểm tra lại từ đầu)
  const t = JSON.stringify(rec);
  try { if (t.length < 90000) CacheService.getScriptCache().put('op2:' + id, t, 21600); } catch (e) { /* bỏ qua */ }
  try {
    const sh = opSheet_(SpreadsheetApp.getActiveSpreadsheet(), true), outT = JSON.stringify(rec.out), at = sh.getLastRow() + 1;
    sh.getRange(at, 1, 1, 6).setValues([[Utilities.formatDate(new Date(), TZ_VN, 'dd/MM/yyyy HH:mm:ss'), id, rec.u, rec.a, rec.h, outT.length < 45000 ? outT : JSON.stringify({ ok: true, big: 1 })]]);
    if (at > OPLOG_KEEP + 1000) {   // ghi mốc TRƯỚC khi dọn: thao tác cũ hơn mốc mà gửi lại thì phải đối soát
      const x = sh.getRange(1001, 1).getValue(), m = /^(\d{2})\/(\d{2})\/(\d{4})(?: (\d{2}):(\d{2}):(\d{2}))?/.exec(String(x)), t = x instanceof Date ? x.getTime() : m ? Date.parse(m[3] + '-' + m[2] + '-' + m[1] + 'T' + (m[4] || '23') + ':' + (m[5] || '59') + ':' + (m[6] || '59') + '+07:00') : Date.now();
      PropertiesService.getScriptProperties().setProperty('opCut', String(t)); sh.deleteRows(2, 1000);
    }
    return true;
  } catch (e) { return false; /* ghi nhật ký lỗi: vẫn còn bộ đệm 6 giờ, và ý định ghi (finWal) chưa bị xoá */ }
}
// Tài khoản còn mật khẩu tạm ("admin" lần đầu, hoặc mật khẩu tạm của datLaiMatKhau): chỉ được đăng nhập và đổi mật khẩu
// ===== BÁO PHIẾU MỚI VỀ MÁY QUẢN TRỊ KHI APP ĐÃ ĐÓNG (Web Push, miễn phí) =====
// Trình duyệt cấp cho mỗi máy một địa chỉ nhận tin; máy chủ gửi một tin RỖNG tới đó (không kèm số liệu, tên người), sw.js hiện câu báo cố định.
// Google/Apple/Mozilla đòi máy chủ ký tên bằng khoá P-256 (VAPID); Apps Script không có sẵn chữ ký này nên tính bằng BigInt ở dưới.
// Mỗi địa chỉ gắn với MÃ PHIÊN đăng nhập: đăng xuất, đổi mật khẩu, xoá tài khoản, hạ quyền là hết nhận tin.
const PUSH_KEY = 'pushSubs', PUSH_HOST = /^https:\/\/(fcm\.googleapis\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com)\//;
let PUSH_DUE_ = false;
const EC_ = (function () {
  const B = function (h) { return BigInt('0x' + h); }, P = B('ffffffff00000001000000000000000000000000ffffffffffffffffffffffff'), N = B('ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551'), O = BigInt(0), I = BigInt(1);
  const G = [B('6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'), B('4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5'), I];
  const m = function (a, n) { const r = a % n; return r < O ? r + n : r; };
  const inv = function (a, n) { let x = m(a, n), y = n, u = I, v = O; while (x > I) { const q = y / x; let t = y - q * x; y = x; x = t; t = v - q * u; v = u; u = t; } return m(u, n); };
  const dbl = function (p) { const X = p[0], Y = p[1], Z = p[2]; if (Z === O) return p; const d = m(Z * Z, P), g = m(Y * Y, P), b = m(X * g, P), a = m(BigInt(3) * (X - d) * (X + d), P), x = m(a * a - BigInt(8) * b, P); return [x, m(a * (BigInt(4) * b - x) - BigInt(8) * g * g, P), m(BigInt(2) * Y * Z, P)]; };
  const add = function (p, q) { if (p[2] === O) return q; if (q[2] === O) return p; const z1 = m(p[2] * p[2], P), z2 = m(q[2] * q[2], P), u1 = m(p[0] * z2, P), u2 = m(q[0] * z1, P), s1 = m(p[1] * q[2] * z2, P), s2 = m(q[1] * p[2] * z1, P); if (u1 === u2) return s1 === s2 ? dbl(p) : [I, I, O]; const h = m(u2 - u1, P), r = m(s2 - s1, P), h2 = m(h * h, P), h3 = m(h * h2, P), v = m(u1 * h2, P), x = m(r * r - h3 - BigInt(2) * v, P); return [x, m(r * (v - x) - s1 * h3, P), m(h * p[2] * q[2], P)]; };
  const mul = function (k) { let r = [I, I, O], q = G; while (k > O) { if (k % BigInt(2) === I) r = add(r, q); q = dbl(q); k = k / BigInt(2); } const zi = inv(r[2], P), z2 = m(zi * zi, P); return [m(r[0] * z2, P), m(r[1] * z2 * zi, P)]; };
  const hex = function (x) { return ('0'.repeat(64) + x.toString(16)).slice(-64); };
  return {
    pub: function (d) { const q = mul(B(d)); return '04' + hex(q[0]) + hex(q[1]); },
    sign: function (d, z, k) { const kk = m(B(k), N - I) + I, r = m(mul(kk)[0], N), s = m(inv(kk, N) * (B(z) + r * B(d)), N); if (r === O || s === O) throw new Error('ký lại'); return hex(r) + hex(s); }
  };
})();
function hexOf_(bytes) { return bytes.map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join(''); }
function b64u_(x) { return Utilities.base64EncodeWebSafe(x).replace(/=+$/, ''); }
function hexB64u_(h) { const a = []; for (let i = 0; i < h.length; i += 2) { const v = parseInt(h.substr(i, 2), 16); a.push(v > 127 ? v - 256 : v); } return b64u_(a); }
function sha_(t) { return hexOf_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, t, Utilities.Charset.UTF_8)); }
function vapidKey_() {   // tạo một lần, nằm trong Script Properties (không có trong mã)
  const p = PropertiesService.getScriptProperties(); let k = null; try { k = JSON.parse(p.getProperty('vapid') || 'null'); } catch (e) { k = null; }
  if (k && k.d && k.pub) return k;
  const d = '0' + sha_([1, 2, 3, 4].map(function () { return Utilities.getUuid(); }).join('|')).slice(1);   // chữ số đầu 0 → luôn nhỏ hơn bậc của đường cong
  k = { d: d, pub: hexB64u_(EC_.pub(d)) }; p.setProperty('vapid', JSON.stringify(k)); return k;
}
function vapidAuth_(endpoint) {
  const aud = String(endpoint).match(/^https:\/\/[^\/]+/)[0], k = vapidKey_(), c = CacheService.getScriptCache(), ck = 'vapid:' + aud + k.pub.slice(0, 12);
  let t = c.get(ck);
  if (!t) {
    const head = b64u_(JSON.stringify({ typ: 'JWT', alg: 'ES256' })) + '.' + b64u_(JSON.stringify({ aud: aud, exp: Math.floor(Date.now() / 1000) + 43200, sub: APP_URL }));
    t = head + '.' + hexB64u_(EC_.sign(k.d, sha_(head), sha_(k.d + '|' + head + '|' + Utilities.getUuid())));
    c.put(ck, t, 21600);
  }
  return 'vapid t=' + t + ', k=' + k.pub;
}
function pushList_() { try { const l = JSON.parse(PropertiesService.getScriptProperties().getProperty(PUSH_KEY) || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; } }
function pushSave_(l) { let k = l.slice(-20); while (k.length && JSON.stringify(k).length > 8500) k = k.slice(1); PropertiesService.getScriptProperties().setProperty(PUSH_KEY, JSON.stringify(k)); }
// đổi danh sách dưới khoá: hai máy cùng bật thì không mất máy nào
function pushEdit_(f) { const lk = LockService.getScriptLock(); try { lk.waitLock(8000); } catch (e) { return false; } try { pushSave_(f(pushList_())); return true; } finally { lk.releaseLock(); } }
function pushWho_(x) {   // người nhận còn phiên hợp lệ, còn quyền duyệt, được xem trại này?
  try { const r = JSON.parse(PropertiesService.getScriptProperties().getProperty(x.s) || 'null'), u = r && usersLoad_().find(function (y) { return y.id === r.u; }); if (!u || sessMark_(u) !== r.v || Date.now() - (r.a || 0) > SESS_DAYS * 864e5) return null; const w = whoOf_(u); return w.role === 'admin' && !w.def ? w : null; } catch (e) { return null; }
}
function pushTo_(list) {   // trả mã HTTP từng máy
  if (!list.length) return [];
  return UrlFetchApp.fetchAll(list.map(function (x) { return { url: x.e, method: 'post', payload: '', contentType: 'application/octet-stream', muteHttpExceptions: true, headers: { Authorization: vapidAuth_(x.e), TTL: '86400', Urgency: 'high', Topic: 'phieu' } }; })).map(function (r) { return r.getResponseCode(); });
}
function pushSend_() {   // có phiếu mới: báo các máy quản trị đã bật. Lỗi thì bỏ qua, việc gửi phiếu đã xong rồi
  try {
    const all = pushList_(); if (!all.length) return;
    const dead = {}, to = all.filter(function (x) { const w = pushWho_(x); if (!w) dead[x.e] = 1; return w && farmOk_(w, FARM_); });
    pushTo_(to).forEach(function (code, i) { if (code === 404 || code === 410) dead[to[i].e] = 1; });
    if (Object.keys(dead).length) pushEdit_(function (l) { return l.filter(function (x) { return !dead[x.e]; }); });
  } catch (e) { /* bỏ qua */ }
}
function pushSet_(who, body) {
  if (who.role !== 'admin') return out_({ ok: false, error: 'Chỉ quản trị / quản lý mới nhận báo phiếu chờ duyệt.' });
  if (!who.sess) return out_({ ok: false, error: 'Hãy đăng nhập lại rồi bật.' });
  if (body.off) { const ok = pushEdit_(function (l) { return l.filter(function (x) { return x.s !== who.sess; }); }); return ok ? out_({ ok: true, on: 0 }) : out_({ ok: false, busy: 1, error: 'Hệ thống đang bận, hãy thử lại.' }); }
  if (!body.endpoint) return out_({ ok: true, key: vapidKey_().pub });
  const e = String(body.endpoint); if (e.length > 700 || !PUSH_HOST.test(e)) return out_({ ok: false, error: 'Trình duyệt này chưa được hỗ trợ báo phiếu.' });
  const me = { e: e, s: who.sess };
  if (!pushEdit_(function (l) { return l.filter(function (x) { return x.e !== e && x.s !== who.sess; }).concat(me); })) return out_({ ok: false, busy: 1, error: 'Hệ thống đang bận, hãy thử lại.' });
  let code = 0; if (body.test) { try { code = pushTo_([me])[0]; } catch (err) { return out_({ ok: false, error: 'Chưa gửi được tin thử: ' + (err && err.message || err) }); } }
  return out_({ ok: true, on: 1, code: code });
}
const DEF_ALLOWED = { login: 1, ping: 1, passChange: 1, subs: 1, logout: 1, logoutOthers: 1 };

let T0_ = 0;
let RAW_NEW_ = null;   // sổ Trang trại sau khi duyệt phiếu { gen: đời lúc bắt đầu đọc, raw }: cất vào bộ đệm ngay sau khi đổi đời
function handle_(token, body) {
  T0_ = Date.now(); V1BG_ = false;
  if (failCount_(body) >= FAIL_MAX) return out_({ ok: false, busy: 1, error: 'Máy này nhập sai mật khẩu quá nhiều lần. Hãy thử lại sau 15 phút.' });
  if (failGlobal_() >= FAIL_G_LOCK && !knownDid_(body)) return out_({ ok: false, busy: 1, error: 'Hệ thống đang tạm chặn đăng nhập từ máy mới 15 phút vì có nhiều lần nhập sai mật khẩu. Máy đã từng đăng nhập vẫn vào được bình thường.' });
  const who = roleOf_(token), isSess = String(token || '').indexOf(SESS_PREFIX) === 0;
  if (!who && isSess) return out_({ ok: false, auth: 1, error: 'Sai mã bảo mật: phiên đăng nhập đã hết hạn hoặc đã bị đăng xuất. Hãy đăng nhập lại.' });   // không tính là nhập sai mật khẩu
  if (who && body && body.action === 'login') { try { CacheService.getScriptCache().remove(failKey_(body)); } catch (e) { /* bỏ qua */ } okDidAdd_(body); }
  if (who && (body.action === 'logout' || body.action === 'logoutOthers')) {
    const lk = LockService.getScriptLock(); try { lk.waitLock(10000); } catch (e) { return out_({ ok: false, busy: 1, error: 'Hệ thống đang bận, hãy thử lại.' }); }
    try {
      if (body.action === 'logout') { if (who.sess) { PropertiesService.getScriptProperties().deleteProperty(who.sess); try { CacheService.getScriptCache().remove(who.sess); } catch (e) { /* bỏ qua */ } } return out_({ ok: true }); }
      return out_({ ok: true, n: sessPurge_(who.id, who.sess || '') });
    } finally { lk.releaseLock(); }
  }
  if (!who) { failAdd_(body); if (body && body.action === 'login') logAccess_(null, 'Đăng nhập sai mã', body, 300); return out_({ ok: false, error: 'Sai mã bảo mật' }); }

  const action = body.action || 'sync';
  WHO_ = who;
  // Thao tác GHI vào sổ của một trại: mã trại phải có thật trong danh mục và được phép – KHÔNG tự đổi sang trại khác (tránh ghi nhầm trại).
  // Chỉ thao tác đọc (đăng nhập, tải số liệu) mới được tự chọn trại thay thế.
  const farmWrite = action === 'sync' || action === 'approve' || action === 'rejectSub' || action === 'setConfig' || (Object.prototype.hasOwnProperty.call(FIN_ACTIONS, action) && FIN_ACTIONS[action] === 1);
  if (farmWrite) {
    const want = String(body.farm || '').toUpperCase(), cat0 = catRead_();
    if (cat0.farms.length) {
      if (!want) return out_({ ok: false, error: 'Thiếu mã trại – không ghi. Hãy tải lại app rồi thử lại.', farmBad: 1 });
      if (!cat0.farms.some(function (x) { return x.code === want; })) return out_({ ok: false, error: 'Trại ' + want + ' không có trong danh mục – không ghi.', farmBad: 1 });
      if (!farmOk_(who, want)) return out_({ ok: false, error: 'Tài khoản không được ghi vào trại ' + want + ' – không ghi.', farmBad: 1 });
    } else if (want && want !== 'QN1') return out_({ ok: false, error: 'Chưa khởi tạo danh mục trại – không ghi vào ' + want + '.', farmBad: 1 });
    farmSet_(want || 'QN1');
  } else farmSet_(farmPick_(who, body.farm));
  if (!farmOk_(who, FARM_)) return out_({ ok: false, error: 'Tài khoản này chưa được giao trại nào có trong danh mục. Hỏi quản trị viên.' });
  if (who.def && !DEF_ALLOWED[action]) return out_({ ok: false, error: 'Tài khoản đang dùng mật khẩu tạm (mặc định). Hãy đổi mật khẩu trước khi dùng app (Menu → Đăng nhập → Đổi mật khẩu).', mustChange: true });
  if (action === 'usersList' || action === 'userSave' || action === 'userDel' || action === 'passChange') {
    const lk = LockService.getScriptLock();
    if (action !== 'usersList') { try { lk.waitLock(20000); } catch (e) { return out_({ ok: false, busy: 1, error: 'Hệ thống đang bận, hãy thử lại.' }); } }
    try { usersMemo_ = null; return usersAct_(who, action, body); } finally { if (action !== 'usersList') lk.releaseLock(); }
  }
  const finAct = Object.prototype.hasOwnProperty.call(FIN_ACTIONS, action);
  if (finAct && who.role === 'entry') return out_({ ok: false, error: 'Tài khoản nhập liệu không được xem trang này' });
  const writes = action === 'sync' || action === 'setConfig' || action === 'approve' || action === 'rejectSub' || (finAct && FIN_ACTIONS[action] === 1);
  if ((action === 'setConfig' || action === 'approve' || action === 'rejectSub') && who.role !== 'admin') return out_({ ok: false, error: 'Bạn không có quyền thực hiện thao tác này' });
  if (action === 'sync' && who.role === 'viewer') return out_({ ok: false, error: 'Bạn chỉ có quyền xem, không được sửa hoặc xóa số liệu' });
  if (action === 'accessLog') {   // chỉ quản trị viên
    if (who.role !== 'admin' || who.mgr || who.farms) return out_({ ok: false, error: 'Chỉ quản trị viên mới xem được nhật ký đăng nhập.' });
    accFlush_();
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ACCESS_SHEET), last = sh ? sh.getLastRow() : 0;
    if (last < 2) return out_({ ok: true, rows: [] });
    const take = Math.min(last - 1, 500), vals = sh.getRange(last - take + 1, 1, take, 5).getDisplayValues().reverse();
    return out_({ ok: true, rows: vals.map(function (r) { return { t: r[0], name: r[1], role: r[2], kind: r[3], dev: r[4] }; }) });
  }
  if (action === 'pushSet') return pushSet_(who, body);
  if (action === 'catList') return out_({ ok: true, farm: FARM_, cat: catPublic_() });
  if (action === 'catSave') {
    if (who.role !== 'admin') return out_({ ok: false, error: 'Chỉ quản trị / quản lý mới sửa được danh mục Trại / Lứa.' });
    const lk = LockService.getScriptLock(); try { lk.waitLock(20000); } catch (e) { return out_({ ok: false, busy: 1, error: 'Hệ thống đang bận, hãy thử lại.' }); }
    try { return catSave_(body); } catch (e) { return out_({ ok: false, error: String(e && e.message || e) }); } finally { lk.releaseLock(); }
  }
  if (action === 'luaRowsFix') {   // Kiểm toán 09: tạo bù dòng ngày của một lứa (an toàn chạy nhiều lần: chỉ thêm ngày còn thiếu ở cuối)
    if (who.role !== 'admin') return out_({ ok: false, error: 'Chỉ quản trị / quản lý mới làm được.' });
    const code = String(body.code || '').toUpperCase(), l = catRead_().luas.filter(function (x) { return x.code === code; })[0];
    if (!l || !farmOk_(who, l.farm)) return out_({ ok: false, error: 'Không thấy lứa ' + code + '.' });
    const lk = LockService.getScriptLock(); try { lk.waitLock(20000); } catch (e) { return out_({ ok: false, busy: 1, error: 'Hệ thống đang bận, hãy thử lại.' }); }
    try {
      const ss = SpreadsheetApp.getActiveSpreadsheet(); let rows = null, cull = null;
      try { rows = luaRows_(ss, code, false); } catch (e) { rows = { error: String(e && e.message || e) }; }
      if (body.cull) { try { cull = cullThu_(ss, code, body); } catch (e) { cull = { error: String(e && e.message || e) }; } }
      // z19 (kiểm toán P1 – thiếu tab): chỉ báo xong khi từng bước thật sự xong
      return out_({ ok: true, cat: catPublic_(), rows: rows, cull: cull, incomplete: !!(rows && rows.error) || !!(cull && (cull.error || cull.conflict)) });
    }
    catch (e) { return out_({ ok: false, error: String(e && e.message || e) }); } finally { lk.releaseLock(); }
  }
  if (action === 'v1Push') { if (who.role === 'viewer') return out_({ ok: true, n: 0 }); const done = v1sPush_(); rowsAuto_(); finWarm_(who); return done; }   // việc nền: chép V1, bổ sung dòng ngày, dựng sẵn Thu chi
  if (action === 'luaStats' && who.role === 'entry') return out_({ ok: false, error: 'Tài khoản nhập liệu không được xem trang này' });
  if (action === 'luaStats') return out_({ ok: true, luas: luaStats_(who) });
  if (action === 'priceRefList') { if (who.role === 'entry') return out_({ ok: false, error: 'Tài khoản nhập liệu không được xem trang này' }); return out_({ ok: true, rows: priceRefRead_() }); }
  if (action === 'priceRefSet') {
    if (who.role !== 'admin') return out_({ ok: false, error: 'Chỉ quản trị / quản lý mới nhập được giá tham khảo.' });
    const lk = LockService.getScriptLock(); try { lk.waitLock(20000); } catch (e) { return out_({ ok: false, busy: 1, error: 'Hệ thống đang bận, hãy thử lại.' }); }
    try { return priceRefSet_(who, body); } finally { lk.releaseLock(); }
  }
  if (action === 'login') logAccess_(who, 'Đăng nhập', body, 0);   // không mở Sheet ở đây: dòng ngày mới do 'list' bổ sung (rowsAuto_)
  else if (action === 'list' || action === 'finList') logAccess_(who, 'Truy cập', body, 1800);
  const lock = LockService.getScriptLock();
  if (writes) { try { lock.waitLock(25000); } catch (err) { return out_({ ok: false, busy: 1, error: 'Hệ thống đang bận (có người khác đang ghi). Hãy thử lại sau vài giây.' }); } }
  const opId = writes && typeof body.opId === 'string' && /^[A-Za-z0-9_-]{8,40}$/.test(body.opId) ? body.opId : '';
  const opH = opId ? opHash_(action, body) : '', opU = String(who.id || who.name || '');
  if (opId) {
    const done = opGet_(opId);
    if (done && done.err) { lock.releaseLock(); return out_({ ok: false, busy: 1, error: 'Chưa đọc được nhật ký chống ghi trùng nên chưa ghi. App sẽ tự gửi lại.' }); }
    if (done) {
      lock.releaseLock();
      if (done.u !== opU || done.a !== action || done.h !== opH) return out_({ ok: false, conflict: 1, error: 'Mã thao tác này đã dùng cho một thao tác khác nên KHÔNG ghi. Hãy tải lại app rồi làm lại.' });
      if (done.out && done.out.unsure) return unsure_('Lần ghi trước bị ngắt giữa chừng đã lâu, không còn đủ dấu vết để tự ghi tiếp.');
      const o = done.out || { ok: true }; o.dup = 1; return out_(o);
    }
  }
  WAL_ = null;
  if (opId && (action === 'finAdd' || action === 'finAddMany' || (action === 'periodSet' && !body.row))) {
    let bad = null;
    try {
      const w = action === 'periodSet' ? null : walFind_(opId, opU, action, opH, body.wv === 1);
      if (!w && opTooOld_(opId)) bad = unsure_('Lần bấm lưu này đã quá cũ, nhật ký chống trùng của thời gian đó đã được dọn nên không biết đã ghi hay chưa.');
      else if (action !== 'periodSet') WAL_ = { id: opId, u: opU, a: action, h: opH, w: w };
    } catch (e) { bad = out_({ ok: false, busy: 1, error: 'Chưa đọc được nhật ký chống ghi trùng nên chưa ghi. App sẽ tự gửi lại.' }); }
    if (bad) { lock.releaseLock(); return bad; }
  }
  lastOut_ = null; RAW_NEW_ = null; PUSH_DUE_ = false;
  V1BG_ = (writes && body.v1bg === 1 && v1sHas_(who, action)) || (action === 'list' && v1sDaily_(who));   // máy chủ p: mở app lần đầu mỗi ngày → app gọi v1Push ở nền để đối chiếu, chép bù sang V1
  try {
    if (finAct) {
      const ss0 = SpreadsheetApp.getActiveSpreadsheet();
      return action === 'finList' ? finList_(ss0, who, body.fresh === true) : action === 'labList' ? labList_(ss0, who, body.fresh === true) : action === 'labFile' ? labFile_(ss0, body) : action === 'labHist' ? labHist_(ss0, body) : finDone_(finWrite_(ss0, who, action, body));
    }
    // ---- Đường nhanh (không mở Google Sheet nên rất nhanh) ----
    if (action === 'subs') {
      // Chỉ trả "số phiên bản" của hàng chờ duyệt để máy khách biết có thay đổi hay chưa
      // kèm "đời" dữ liệu (gen): máy khách thấy gen đổi mới tải lại Trang trại / Xuất hàng / Thu chi → không phải tải lại liên tục
      // Quản trị đang có số phiên bản khác (body.ver): gửi luôn các phiếu chờ duyệt, app hiện ngay khỏi phải gọi thêm 'list'
      const gm = genRead_(), gF = gm.gen + '.' + gm.genF, sp = PropertiesService.getScriptProperties(), ver = sp.getProperty(fk_('subsVer')) || '0';
      let news; if (who.role === 'admin' && body.ver !== undefined && String(body.ver) !== ver) { const all = loadSubs_(sp); news = Object.keys(all).sort().map(function (d) { return subOut_(d, all[d]); }); }
      return out_({ ok: true, ver: ver, submissions: news, role: who.role, gen: cacheGen_(), gl: gF, gs: gF + '.' + gm.genS, gb: gm.gen + '.' + gm.genL, v1: who.role !== 'viewer' && v1sLate_(gm.due) ? 1 : undefined });
    }
    if (action === 'sync' && who.role === 'entry') {
      // Người nhập liệu: chỉ đưa vào hàng chờ duyệt. Dòng trong Sheet và số gà chết được kiểm tra lại khi quản trị viên duyệt.
      if ((body.deletes || []).length) return reject_('tài khoản nhập liệu không được xóa số liệu.');
      const list = body.rows || [];
      if (!list.length) return out_({ ok: true, updated: 0, missing: [] });
      if (list.length > 31) return reject_('gửi quá nhiều ngày cùng lúc.');
      const p = PropertiesService.getScriptProperties(), today = todayVn_(), subs = loadSubs_(p), accept = [], conflicts = [], locked = loadLocked_(p);
      for (let i = 0; i < list.length; i++) {
        const r = list[i], d = String(r.date || '');
        if (!isDate_(d)) return reject_('ngày không hợp lệ.');
        if (d > today) return reject_('không được nhập số liệu của ngày chưa tới (' + d.split('-').reverse().join('/') + ').');
        if (locked.indexOf(d) >= 0) return reject_('ngày ' + d.split('-').reverse().join('/') + ' đã được quản trị viên duyệt và ghi vào sổ, tài khoản nhập liệu không được sửa. Cần sửa hãy nhờ quản trị viên.');
        if (subs[d] && subs[d].by !== who.name) return reject_('ngày ' + d.split('-').reverse().join('/') + ' đã có số liệu do ' + subs[d].by + ' gửi, đang chờ quản trị viên duyệt.');
        const v = [r.whiteEggs, r.redEggs, r.brokenEggs, r.deaths].map(Number);
        if (v.some(function (x) { return !isFinite(x) || x < 0 || x > 1000000; })) return reject_('số liệu không hợp lệ.');
        if (subs[d] && dayLech_(r.base, subs[d], r)) { const c = subs[d]; conflicts.push({ date: d, cur: { whiteEggs: num_(c.whiteEggs), redEggs: num_(c.redEggs), brokenEggs: num_(c.brokenEggs), huyEggs: 0, deaths: num_(c.deaths), notes: String(c.notes || '') } }); continue; }
        accept.push(r);
      }
      accept.forEach(function (r) {
        subs[r.date] = { by: who.name, at: new Date().toISOString(), deaths: Math.floor(Number(r.deaths)), whiteEggs: Math.floor(Number(r.whiteEggs)), redEggs: Math.floor(Number(r.redEggs)), brokenEggs: Math.floor(Number(r.brokenEggs)), notes: String(r.notes || '').slice(0, 240) };
      });
      if (encodeURIComponent(JSON.stringify(subs)).replace(/%[0-9A-F]{2}/g, 'x').length > 8800) return reject_('đang có quá nhiều ngày chờ duyệt. Hãy nhờ quản trị viên duyệt bớt rồi gửi lại.');   // hàng chờ nằm trong một khoá ≤ 9 KB
      if (accept.length) { saveSubs_(p, subs); PUSH_DUE_ = true; }
      return out_({ ok: true, updated: accept.length, missing: [], conflicts: conflicts });
    }

    // 'list': sổ đang có trong bộ nhớ đệm (đúng đời dữ liệu) → không phải mở Google Sheet
    if (action === 'list' && body.fresh !== true) {
      const g0 = cacheGen_('F'), hit = cacheGet_('listRaw', g0);
      if (hit) return out_(listMake_(who, hit, g0));
    }
    if (action === 'login' && !who.sess) {   // đăng nhập bằng mật khẩu → cấp mã phiên (app lưu mã phiên, không lưu mật khẩu)
      const u = usersLoad_().find(function (x) { return x.id === who.id; });
      return out_({ ok: true, sheet: SHEET_NAME, role: who.role, mgr: !!who.mgr, name: who.name, uid: who.id || '', def: !!who.def, today: todayVn_(), srv: SERVER_VERSION, sess: u ? sessNew_(u, body) : '', farm: FARM_, cat: catPublic_(), first: body.first === 1 && !who.def ? loginData_(who) : undefined });
    }
    if (action === 'ping' || action === 'login') return out_({ ok: true, sheet: SHEET_NAME, role: who.role, mgr: !!who.mgr, name: who.name, uid: who.id || '', def: !!who.def, today: todayVn_(), srv: SERVER_VERSION, farm: FARM_, cat: catPublic_() });   // không mở Google Sheet → đăng nhập nhanh
    if (action === 'diag') return diag_(who);
    let listBusy = false;
    if (action === 'list' && who.role !== 'entry' && body.fresh !== true) {
      // Đang có máy khác dựng sổ Trang trại (đọc Sheet): trả ngay bản gần nhất thay vì cùng đọc Sheet → không dồn hàng làm Google chậm
      try {
        const c = CacheService.getScriptCache();
        if (c.get('listBusy@' + FARM_)) {
          const last = cacheGet_('listRawLast', '');
          if (last) return out_(listMake_(who, last, '', true));
        } else { c.put('listBusy@' + FARM_, '1', 90); listBusy = true; }
      } catch (e) { /* không có bộ nhớ đệm: cứ đọc Sheet */ }
    }
    if (action === 'list') rowsAuto_();   // phiên đăng nhập kéo dài 90 ngày nên 'login' hiếm khi chạy; mỗi ngày một lần, trước khi lấy đời dữ liệu
    const listGen = action === 'list' ? cacheGen_('F') : '';
    if (action === 'list') accFlush_();
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_NAME);
    if (!sheet) return out_({ ok: false, error: 'Không thấy tab "' + SHEET_NAME + '" trong file' });
    const props = PropertiesService.getScriptProperties();

    if (action === 'ping' || action === 'login') return out_({ ok: true, sheet: SHEET_NAME, role: who.role, mgr: !!who.mgr, name: who.name, uid: who.id || '', def: !!who.def, today: todayVn_(), srv: SERVER_VERSION, farm: FARM_, cat: catPublic_() });

    if (action === 'setConfig') {
      props.setProperty(fk_('initialFlock'), String(num_(body.initialFlock)));
      if (body.alerts && typeof body.alerts === 'object') {
        const a = body.alerts, clean = {};
        ['deathDay', 'death7', 'rateMin', 'rateDrop', 'brokenDay', 'brokenHigh', 'broken7'].forEach(function (k) {
          const n = Number(a[k]);
          if (isFinite(n) && n >= 0 && n <= 100) clean[k] = n;
        });
        props.setProperty(fk_('alerts'), JSON.stringify(clean));
      }
      return out_({ ok: true });
    }

    // Đọc toàn bộ số liệu để các máy làm mới cho nhau
    if (action === 'list') {
      const raw = listRaw_(ss, sheet, body.fresh === true);
      saveLocked_(props, lockedFrom_(raw, raw.block));
      if (listBusy) { try { CacheService.getScriptCache().remove('listBusy@' + FARM_); } catch (e) { /* tự hết sau 90 giây */ } }
      return out_(listMake_(who, raw, listGen));
    }

    // Quản trị viên duyệt / từ chối số liệu do nhập liệu gửi
    if (action === 'approve' || action === 'rejectSub') {
      const date = String(body.date || ''), subs = loadSubs_(props), s = subs[date];
      if (!s) return out_({ ok: false, error: 'Không còn số liệu chờ duyệt của ngày này (có thể đã được xử lý).' });
      if (body.at && String(s.at) !== String(body.at)) return out_({ ok: false, error: 'Người nhập vừa sửa lại số liệu ngày này. Hãy xem số mới rồi bấm lại.' });
      if (action === 'approve') {
        const gen0 = cacheGen_('F'), nR = Math.max(0, sheet.getLastRow() - FIRST_ROW + 1), g = sheet.getRange(FIRST_ROW - 1, 1, nR + 1, COL.by).getValues(), b0 = g.slice(1), dates = datesOf_(ss, sheet, b0);   // MỘT lần đọc cả sổ
        const row = dates.rowOf[date];
        if (!row) return out_({ ok: false, error: 'Sheet chưa có dòng cho ngày ' + date.split('-').reverse().join('/') + '. Hãy thêm ngày vào cột A rồi duyệt lại.' });
        const err = checkEntry_(row > FIRST_ROW ? Number(b0[row - 1 - FIRST_ROW][3]) : NaN, s);
        if (err) return out_({ ok: false, error: 'Không duyệt được: ' + err });
        const w = writeEntryRow_(sheet, row, s, s.by, g[0]), block = b0.map(function (r) { return r.slice(COL.deaths - 1); }), cells = block[row - FIRST_ROW];
        w.v.forEach(function (x, i) { cells[i] = x; }); cells[COL.notes - COL.deaths] = w.note; cells[COL.by - COL.deaths] = w.by;
        RAW_NEW_ = { gen: gen0, raw: { count: nR, keys: dates.keys, block: block, at: Date.now() } };
        const lk = loadLocked_(props); if (lk.indexOf(date) < 0) { lk.push(date); saveLocked_(props, lk); }
      }
      delete subs[date]; saveSubs_(props, subs);
      return out_({ ok: true });
    }

    // Ghi số liệu: chỉ ghi những dòng thật sự thay đổi. MỘT lần đọc cả khối A..N (kèm dòng tiêu đề)
    const nRows = Math.max(0, sheet.getLastRow() - FIRST_ROW + 1);
    const grid = sheet.getRange(FIRST_ROW - 1, 1, nRows + 1, COL.by).getValues(), head = grid[0], body0 = grid.slice(1), dates = datesOf_(ss, sheet, body0);
    const missing = [], conflicts = [], saved = [];
    let updated = 0;
    const rows = body.rows || [];
    if (rows.length && !String(head[COL.notes - 1] || '').trim()) {
      sheet.getRange(2, COL.notes).setValue('Ghi chú');
    }
    if (rows.length && !String(head[COL.by - 1] || '').trim()) {
      sheet.getRange(2, COL.by).setValue('Người nhập');
    }
    const current = body0.map(function (r) { return r.slice(COL.deaths - 1); });

    rows.forEach(function (r) {
      const row = dates.rowOf[r.date];
      if (!row) { missing.push(r.date); return; }
      const cur = current[row - FIRST_ROW], has = dayCur_(cur);
      if (dayLech_(r.base, has, r)) { conflicts.push({ date: r.date, cur: has }); return; }
      saved.push(r.date);
      const red = num_(r.redEggs), broken = num_(r.brokenEggs), huy = num_(r.huyEggs);
      const next = [num_(r.deaths), num_(r.whiteEggs), red || '', broken || '', huy || ''];
      const note = String(r.notes || '');
      const same = next.every(function (v, k) { return cur[k] === v; });   // so sánh cả kiểu: ô số lưu dạng chữ sẽ được ghi đè thành số
      if (!same) sheet.getRange(row, COL.deaths, 1, 5).setValues([next]);
      if (String(cur[COL.notes - COL.deaths] || '') !== note) sheet.getRange(row, COL.notes).setValue(lit_(note));
      // Ghi tên người nhập khi dòng chưa có (sửa lại số liệu của người khác không đổi tên người nhập)
      if (!String(cur[COL.by - COL.deaths] || '').trim() && next[1] !== '') sheet.getRange(row, COL.by).setValue(lit_(who.name));
      if (!same || String(cur[COL.notes - COL.deaths] || '') !== note) updated++;
    });

    (body.deletes || []).forEach(function (d) {
      const row = dates.rowOf[d];
      if (!row) return;
      const has = dayCur_(current[row - FIRST_ROW]);
      if (dayLech_((body.delBase || {})[d], has, null)) { conflicts.push({ date: d, cur: has }); return; }
      sheet.getRange(row, COL.deaths, 1, 5).setValues([[0, '', '', '', '']]);
      sheet.getRange(row, COL.notes).setValue('');
      sheet.getRange(row, COL.by).setValue('');
      updated++;
    });

    SpreadsheetApp.flush();
    if (rows.length || (body.deletes || []).length) props.deleteProperty(fk_('lockedDates'));   // quản trị viên vừa ghi/xóa: tính lại danh sách ngày đã khóa ở lần sau
    const result = { ok: true, updated: updated, missing: missing, conflicts: conflicts, saved: saved, tab: missing.length ? SHEET_NAME : undefined };
    if (missing.length && !updated) {
      result.debug = {
        dongDauTien: FIRST_ROW,
        soDongNgay: Object.keys(dates.rowOf).length,
        o_A_dau: dates.values.slice(0, 2).map(function (r, i) { return { kieu: Object.prototype.toString.call(r[0]), hienThi: dates.displays[i][0] || String(dates.keys[i] || '').split('-').reverse().join('/') }; }),
        muiGio: dates.tz
      };
    }
    return out_(result);
  } catch (err) {
    return out_({ ok: false, exc: 1, error: String(err && err.message || err) });
  } finally {
    if (writes) {
      if (opId) {
        const rec = { u: opU, a: action, h: opH, out: lastOut_ }, kept = opPut_(opId, rec), o0 = WAL_ && WAL_.w ? WAL_.w.id : '';
        if (WAL_ && kept && (!o0 || o0 === opId || opPut_(o0, rec))) walDel_([opId, o0]);   // nhật ký đã lưu chắc mới bỏ ý định ghi
      }
      WAL_ = null;
      if (!(lastOut_ && lastOut_.ok === false && !lastOut_.exc)) {   // bị từ chối rõ ràng = chưa ghi gì → không bắt mọi máy tải lại, không chép sang V1
        // chỉ đổi đời nhóm dữ liệu vừa ghi (ghi sổ Trang trại cũng làm đổi Xuất hàng vì số trứng lấy từ đó – đã ghép trong cacheGen_('S'))
        // phiếu chờ duyệt (gửi / từ chối) không đổi sổ: chỉ số phiên bản hàng chờ (subsVer) đổi, bộ đệm của sổ giữ nguyên cho mọi máy
        const onlyQueue = action === 'rejectSub' || (action === 'sync' && who.role === 'entry');
        if (!onlyQueue) {
          const same = RAW_NEW_ && lastOut_ && lastOut_.ok && cacheGen_('F') === RAW_NEW_.gen;   // có người sửa tay trong Sheet lúc đang duyệt: không dùng bản nhớ này
          bumpGen_(/^lab/.test(action) ? ['L'] : finAct ? ['S'] : ['F']);
          if (same) { cachePut_('listRaw', cacheGen_('F'), RAW_NEW_.raw); cachePut_('listRawLast', '', RAW_NEW_.raw); }   // duyệt xong máy nào mở cũng có sổ ngay, khỏi đọc lại Sheet
        }
        if (v1sHas_(who, action)) { if (V1BG_) v1sDueAdd_(action, finAct); else v1sAfterWrite_(action, finAct); }   // z40: chép sang V1 (lỗi không ảnh hưởng việc lưu ở V2); app mới: chép ở yêu cầu riêng để khỏi chờ
      }
      lock.releaseLock();
      if (PUSH_DUE_) { PUSH_DUE_ = false; pushSend_(); }   // sau khi nhả khoá: không bắt người khác chờ
    }
  }
}


/* ================= V2: NHIỀU TRẠI – NHIỀU LỨA =================
 * Danh mục nằm ở 2 tab TRẠI và LỨA (sửa trong app: Menu → Trại & Lứa, hoặc sửa tay trong Sheet).
 * Mỗi trại có bộ tab riêng (số liệu ngày, xuất hàng, thu chi, xét nghiệm) cùng cấu trúc V1. Mỗi yêu cầu từ app gửi kèm `farm`
 * (mã trại) → farmSet_ đổi tên các tab đang dùng; cài đặt (Script Properties) và bộ nhớ đệm cũng tách theo trại.
 * Mỗi trại nuôi TỪNG LỨA MỘT: lứa = khoảng ngày [Ngày nhập gà → Ngày kết thúc] (trống = đang nuôi).
 */
const SHEET_FARMS = 'TRẠI', SHEET_LUA = 'LỨA';
const FARM_HEAD = ['Mã trại', 'Tên trại', 'Địa chỉ', 'Người phụ trách', 'Tab số liệu ngày', 'Tab xuất hàng', 'Tab thu chi', 'Tab xét nghiệm', 'Ghi chú'];
const LUA_HEAD = ['Mã lứa', 'Mã trại', 'Tên lứa', 'Giống', 'Ngày nhập gà', 'Nhập xong', 'Tuổi khi nhập (tuần)', 'Số gà nhập', 'Giá mua/con', 'Ngày đẻ đầu', 'Ngày kết thúc', 'Gà loại bán (con)', 'Gà loại (kg)', 'Tiền bán gà loại', 'Ghi chú', 'Tỷ lệ vốn lứa', 'Mã GD bán gà loại'];   // Q (z19): mã giao dịch liên kết khoản thu bán gà loại – máy chủ tự ghi, KHÔNG sửa tay   // P: 'Tên: %; Tên: %' – trống = theo % góp vốn
const V1_SHEET_ID = '1Rt6H3p1-d0b1VjBZr0_NjOpj-cnffpfMxUU0b9QL4vc';   // Sheet "Gà Đẻ Trứng QB" của app V1 (đọc khi khởi tạo; từ z40 chép số liệu QN1 từ 22/12 sang)
const V1_TABS = { d: 'TRANG TRẠI Q.NINH-QB', s: 'XUẤT HÀNG', f: 'THU CHI', l: 'XÉT NGHIỆM' };
let FARM_ = '';
function farmTabsDef_(code) { return code === 'QN1' ? { d: V1_TABS.d, s: V1_TABS.s, f: V1_TABS.f, l: V1_TABS.l } : { d: 'SỐ LIỆU ' + code, s: 'XUẤT HÀNG ' + code, f: 'THU CHI ' + code, l: 'XÉT NGHIỆM ' + code }; }
function fk_(key) { return key + '@' + (FARM_ || 'QN1'); }
function isoOf_(v, tz) { if (v === '' || v === null || v === undefined) return ''; const k = v instanceof Date ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : keyOf_(v, '', tz); return k || ''; }
function catBuild_(ss) {
  const tz = ss.getSpreadsheetTimeZone(), farms = [], luas = [];
  const fs = ss.getSheetByName(SHEET_FARMS), ls = ss.getSheetByName(SHEET_LUA);
  if (fs && fs.getLastRow() >= 2) fs.getRange(2, 1, fs.getLastRow() - 1, FARM_HEAD.length).getValues().forEach(function (r) {
    const code = cleanText_(r[0], 12).toUpperCase(); if (!/^[A-Z0-9_-]{1,12}$/.test(code)) return;
    const def = farmTabsDef_(code);
    farms.push({ code: code, name: cleanText_(r[1], 80) || code, addr: cleanText_(r[2], 160), mgr: cleanText_(r[3], 80), tabs: { d: cleanText_(r[4], 90) || def.d, s: cleanText_(r[5], 90) || def.s, f: cleanText_(r[6], 90) || def.f, l: cleanText_(r[7], 90) || def.l }, note: cleanText_(r[8], 240) });
  });
  if (ls && ls.getLastRow() >= 2) ls.getRange(2, 1, ls.getLastRow() - 1, LUA_HEAD.length).getValues().forEach(function (r) {
    const code = cleanText_(r[0], 20).toUpperCase(); if (!code) return;
    const n = function (v) { const x = Number(v); return isFinite(x) && v !== '' ? x : null; };
    luas.push({ code: code, farm: cleanText_(r[1], 12).toUpperCase(), name: cleanText_(r[2], 60) || code, breed: cleanText_(r[3], 40), start: isoOf_(r[4], tz), startEnd: isoOf_(r[5], tz), age: n(r[6]), birds: n(r[7]), price: n(r[8]), lay: isoOf_(r[9], tz), end: isoOf_(r[10], tz), cullN: n(r[11]), cullKg: n(r[12]), cullMoney: n(r[13]), note: cleanText_(r[14], 240), shares: cleanText_(r[15], 1000), cullTx: cleanText_(r[16], 40) });
  });
  luas.sort(function (a, b) { return (a.farm + a.start).localeCompare(b.farm + b.start); });
  return { farms: farms, luas: luas };
}
let CAT_ = null;
// Danh mục quá dài (> 9 KB) thì bỏ bản nhớ, mỗi lần đọc thẳng từ tab TRẠI / LỨA – không được để bản cũ nằm lại
function catStore_(c) {
  const p = PropertiesService.getScriptProperties(); CAT_ = c;
  try { p.setProperty('catalog', JSON.stringify(c)); } catch (e) { try { p.deleteProperty('catalog'); } catch (e2) { /* bỏ qua */ } }
}
function catRead_() {
  if (CAT_) return CAT_;
  const p = PropertiesService.getScriptProperties();
  try { const v = JSON.parse(p.getProperty('catalog') || 'null'); if (v && Array.isArray(v.farms)) return (CAT_ = v); } catch (e) { /* đọc lại tab */ }
  let c = { farms: [], luas: [] };
  try { c = catBuild_(SpreadsheetApp.getActiveSpreadsheet()); if (c.farms.length) catStore_(c); } catch (e) { /* chưa khởi tạo */ }
  return (CAT_ = c);
}
let WHO_ = null;   // người gửi yêu cầu đang xử lý (lọc danh mục theo trại được xem)
// Tài khoản nhập liệu không được xem tiền: bỏ giá mua gà, tiền bán gà loại, tỷ lệ vốn, ghi chú khỏi danh mục lứa trả về
function luaView_(l) {
  if (!WHO_ || WHO_.role !== 'entry') return l;
  return { code: l.code, farm: l.farm, name: l.name, breed: l.breed, start: l.start, startEnd: l.startEnd, age: l.age, birds: l.birds, lay: l.lay, end: l.end };
}
function catPublic_() { const c = catRead_(), ok = function (x) { return farmOk_(WHO_, x); }; return { farms: c.farms.filter(function (f) { return ok(f.code); }).map(function (f) { return { code: f.code, name: f.name, addr: f.addr, mgr: f.mgr, note: f.note, tabs: f.tabs }; }), luas: c.luas.filter(function (l) { return ok(l.farm); }).map(luaView_), all: !(WHO_ && WHO_.farms) }; }
// Trại cho yêu cầu: tài khoản bị giới hạn mà xin trại khác → trại được phép đầu tiên có trong danh mục
function farmPick_(who, code) {
  const want = String(code || '').toUpperCase();
  if (!who || !who.farms || who.farms.indexOf(want) >= 0) return want;
  const c = catRead_(), f = c.farms.filter(function (x) { return who.farms.indexOf(x.code) >= 0; })[0];
  return f ? f.code : who.farms[0];
}
// Chọn trại cho yêu cầu này: mã không có trong danh mục → trại đầu tiên (chưa khởi tạo → QN1 với tên tab V1)
function farmSet_(code) {
  const c = catRead_(), want = String(code || '').toUpperCase();
  const f = c.farms.filter(function (x) { return x.code === want; })[0] || c.farms[0] || { code: 'QN1', tabs: farmTabsDef_('QN1') };
  FARM_ = f.code; SHEET_NAME = f.tabs.d; SHEET_SALES = f.tabs.s; SHEET_FIN = f.tabs.f; SHEET_LAB = f.tabs.l;
  return f;
}
function catSheet_(ss, name, head) {
  let sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold').setBackground('#fde9c9'); sh.setFrozenRows(1); }
  return sh;
}
function catDate_(iso, ss) { return isDate_(iso) ? dateCell_(iso, ss) : ''; }
function catNum_(v) { if (v === '' || v === null || v === undefined) return ''; const n = Number(v); return isFinite(n) ? n : ''; }
// Ghi một trại / một lứa (thêm mới hoặc sửa theo mã). body.farmRow | body.luaRow | body.luaDel
function catSave_(body) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let newLua = '', luaCode = '';
  const findRow = function (sh, code) { const n = sh.getLastRow() - 1; if (n < 1) return 0; const v = sh.getRange(2, 1, n, 1).getValues(); for (let i = 0; i < n; i++) if (String(v[i][0]).trim().toUpperCase() === code) return i + 2; return 0; };
  if ((body.farmRow) && WHO_ && WHO_.farms) return out_({ ok: false, error: 'Tài khoản chỉ xem một số trại nên không thêm / sửa được trại.' });
  if (body.luaDel && WHO_ && WHO_.farms) { const x = catRead_().luas.filter(function (q) { return q.code === String(body.luaDel).toUpperCase(); })[0]; if (x && !farmOk_(WHO_, x.farm)) return out_({ ok: false, error: 'Bạn không quản lý trại này.' }); }
  if (body.farmRow) {
    const f = body.farmRow, code = cleanText_(f.code, 12).toUpperCase();
    if (!/^[A-Z0-9_-]{1,12}$/.test(code)) return out_({ ok: false, error: 'Mã trại chỉ gồm chữ không dấu / số, tối đa 12 ký tự (vd QN2).' });
    const sh = catSheet_(ss, SHEET_FARMS, FARM_HEAD), row = findRow(sh, code), def = farmTabsDef_(code);
    const old = row ? sh.getRange(row, 1, 1, FARM_HEAD.length).getValues()[0] : null;
    const vals = [code, lit_(cleanText_(f.name, 80) || code), lit_(cleanText_(f.addr, 160)), lit_(cleanText_(f.mgr, 80)), old ? old[4] || def.d : def.d, old ? old[5] || def.s : def.s, old ? old[6] || def.f : def.f, old ? old[7] || def.l : def.l, lit_(cleanText_(f.note, 240))];
    if (row) sh.getRange(row, 1, 1, vals.length).setValues([vals]); else sh.appendRow(vals);
    if (!row) farmTabsMake_(ss, code);
  } else if (body.luaRow || body.luaDel) {
    const l = body.luaRow || {}, code = cleanText_(body.luaDel || l.code, 20).toUpperCase();
    if (!/^[A-Z0-9_-]{1,20}$/.test(code)) return out_({ ok: false, error: 'Mã lứa chỉ gồm chữ không dấu / số / gạch ngang (vd QN1-L2).' });
    const sh = catSheet_(ss, SHEET_LUA, LUA_HEAD), row = findRow(sh, code);
    if (body.luaDel) {
      // Kiểm toán 05: lứa đã có khoản chi gán tay hoặc số liệu ngày thì KHÔNG xoá (tránh khoản chi mồ côi) – sửa ngày kết thúc thay vì xoá
      const x = catRead_().luas.filter(function (q) { return q.code === code; })[0];
      if (x) {
        const used = luaUse_(ss, x);
        if (used.chi || used.days || used.thu || used.sales) return out_({ ok: false, error: 'Không xoá được ' + (x.name || code) + ': đã có ' + [used.chi ? used.chi + ' khoản chi gán lứa này' : '', used.thu ? used.thu + ' khoản thu bán gà loại' : '', used.days ? used.days + ' ngày có số liệu' : '', used.sales ? used.sales + ' ngày xuất hàng' : ''].filter(String).join(', ') + '. Lứa đã có phát sinh được giữ lại để đối chiếu – hãy sửa ngày kết thúc lứa thay vì xoá.' });
      }
      if (row) sh.deleteRow(row);
    }
    else {
      const farm = cleanText_(l.farm, 12).toUpperCase();
      if (!farmOk_(WHO_, farm)) return out_({ ok: false, error: 'Bạn không quản lý trại ' + farm + '.' });
      if (!catRead_().farms.some(function (x) { return x.code === farm; })) return out_({ ok: false, error: 'Chưa có trại ' + farm + '.' });
      if (!isDate_(String(l.start || ''))) return out_({ ok: false, error: 'Cần ngày nhập gà của lứa.' });
      if (l.end && (!isDate_(String(l.end)) || l.end < l.start)) return out_({ ok: false, error: 'Ngày kết thúc không hợp lệ.' });
      // Kiểm toán 08: số không âm (số con là số nguyên), thứ tự ngày hợp lý. Ô trống = chưa khai báo (khác số 0).
      const bad = luaCheck_(l); if (bad) return out_({ ok: false, error: bad });
      // Kiểm toán 04: sửa ngày nhập / tuổi / số gà của lứa đã có → tính lại cột dẫn xuất (tuổi, còn lại) trong khoảng lứa
      const old0 = catRead_().luas.filter(function (x) { return x.code === code; })[0];
      if (old0 && old0.farm !== farm) return out_({ ok: false, error: 'Mã lứa ' + code + ' đã dùng cho trại ' + old0.farm + '. Hãy đặt mã khác (vd ' + farm + '-L1).' });
      var wasLinked = !!(old0 && old0.cullTx);
      if (old0 && Number(old0.birds) > 0 && (l.birds === '' || l.birds === null || l.birds === undefined)) return out_({ ok: false, error: 'Không bỏ trống số gà nhập của lứa đã khai báo (' + Number(old0.birds).toLocaleString('vi-VN') + ' con). Hãy sửa thành số đúng.' });
      // z19 (kiểm toán P1 – sửa ở hai thiết bị): app gửi kèm giá trị cũ của các ô bán gà loại; người khác vừa sửa thì từ chối, không ghi đè
      if (old0 && l.old && typeof l.old === 'object') {
        const sameV = function (a, b) { return String(a == null ? '' : a) === String(b == null ? '' : b); };
        if (!['end', 'cullN', 'cullKg', 'cullMoney'].every(function (k) { return sameV(old0[k], l.old[k]); })) return out_({ ok: false, error: 'Lứa ' + (old0.name || code) + ' vừa được sửa ở máy khác. Đã tải lại danh mục, hãy mở lại lứa rồi sửa.', cat: catPublic_() });
      }
      var resetOld = null;
      if (old0 && (old0.start !== l.start || Number(old0.age || 0) !== Number(l.age || 0) || Number(old0.birds || 0) !== Number(l.birds || 0))) {
        resetOld = old0;
        if (old0.start < l.start) {   // dời ngày nhập về sau: các ngày cũ phải chưa có số liệu
          const used = luaUse_(ss, { farm: farm, start: old0.start, end: shiftKey_(l.start, -1) }, true);
          if (used.days) return out_({ ok: false, error: 'Không dời ngày nhập về ' + l.start.split('-').reverse().join('/') + ': đã có số liệu ngày ' + used.first.split('-').reverse().join('/') + ' trước ngày đó.' });
        }
      }
      const others = catRead_().luas.filter(function (x) { return x.farm === farm && x.code !== code; });
      const clash = others.filter(function (x) { return l.start <= (x.end || '9999-12-31') && (l.end || '9999-12-31') >= x.start; })[0];
      if (clash) return out_({ ok: false, error: 'Trùng thời gian với ' + clash.name + ' (' + clash.code + '): mỗi trại nuôi từng lứa một.' });
      const vals = [code, farm, lit_(cleanText_(l.name, 60) || code), lit_(cleanText_(l.breed, 40)), catDate_(l.start, ss), catDate_(l.startEnd, ss), catNum_(l.age), catNum_(l.birds), catNum_(l.price), catDate_(l.lay, ss), catDate_(l.end, ss), catNum_(l.cullN), catNum_(l.cullKg), catNum_(l.cullMoney), lit_(cleanText_(l.note, 240)), lit_(cleanText_(l.shares, 1000))];
      if (row) sh.getRange(row, 1, 1, vals.length).setValues([vals]); else sh.appendRow(vals);
      newLua = row ? '' : code; luaCode = code;
    }
    // z19 (kiểm toán P0 + P1): lứa ĐÃ liên kết khoản thu bán gà loại (mã giao dịch) → mọi lần lưu đều đồng bộ khoản thu đó (sửa tiền, ngày, về 0);
    // lứa chưa từng chọn ghi thu thì giữ nguyên lựa chọn (chỉ ghi khi người dùng chọn cullRec)
    var cullWant = !!body.luaRow && !body.luaDel && (body.cullRec === true || wasLinked === true);
  } else return out_({ ok: false, error: 'Thiếu dữ liệu.' });
  SpreadsheetApp.flush();
  const c = catBuild_(ss); catStore_(c);
  let rows = null, cull = null;
  if (luaCode) {
    try { if (resetOld && resetOld.start < String(body.luaRow.start)) luaClear_(ss, resetOld.farm, resetOld.start, shiftKey_(String(body.luaRow.start), -1)); rows = luaRows_(ss, luaCode, !!newLua || !!resetOld); }
    catch (e) { rows = { error: String(e && e.message || e) }; }
  }
  // Kiểm toán 10: kết thúc lứa + ghi tiền bán gà loại trong CÙNG một yêu cầu; dòng thu mang mã lứa nên lưu lại không ghi trùng
  if (luaCode && cullWant) { try { cull = cullThu_(ss, luaCode, body); } catch (e) { cull = { error: String(e && e.message || e) }; } }
  // Kiểm toán 09: tạo dòng ngày lỗi → báo rõ (incomplete) để app hiện nút "Tạo bù"; z19: dòng nghi trùng (conflict) cũng chưa hoàn tất
  return out_({ ok: true, cat: catPublic_(), rows: rows, cull: cull, incomplete: !!(rows && rows.error) || !!(cull && (cull.error || cull.conflict)) });
}
// Kiểm tra số liệu một lứa (Kiểm toán 08)
function luaCheck_(l) {
  const num = function (k, name, int) { const v = l[k]; if (v === '' || v === null || v === undefined) return ''; const n = Number(v); if (!isFinite(n) || n < 0) return name + ' phải là số không âm.'; if (int && Math.floor(n) !== n) return name + ' phải là số nguyên.'; return ''; };
  const e = num('birds', 'Số gà nhập', true) || num('age', 'Tuổi khi nhập') || num('price', 'Giá mua/con') || num('cullN', 'Số gà loại bán', true) || num('cullKg', 'Số kg gà loại') || num('cullMoney', 'Tiền bán gà loại');
  if (e) return e;
  // z19 (kiểm toán P1 – đàn bằng 0): lứa phải có gà; ô trống = chưa khai báo, số 0 bị chặn (tránh bảng ngày giữ số cũ)
  if (l.birds !== '' && l.birds !== null && l.birds !== undefined && Number(l.birds) === 0) return 'Số gà nhập phải lớn hơn 0 (để trống nếu chưa biết).';
  for (const k of ['startEnd', 'lay', 'end']) if (l[k] && !isDate_(String(l[k]))) return 'Ngày không hợp lệ (' + k + ').';
  if (l.startEnd && l.startEnd < l.start) return 'Ngày nhập xong phải từ ngày nhập gà trở đi.';
  if (l.lay && l.lay < l.start) return 'Ngày đẻ đầu phải từ ngày nhập gà trở đi.';
  if (l.end && l.lay && l.end < l.lay) return 'Ngày kết thúc phải sau ngày đẻ đầu.';
  if (l.end && l.startEnd && l.end < l.startEnd) return 'Ngày kết thúc phải sau ngày nhập xong.';
  return '';
}
// Lứa đã được dùng chưa: số khoản chi gán tay (cột E) và số ngày có số liệu (cột E..K khác 0) trong khoảng ngày của lứa
function luaUse_(ss, l, daysOnly) {
  const f = catRead_().farms.filter(function (x) { return x.code === l.farm; })[0], out = { chi: 0, days: 0, first: '' }; if (!f) return out;
  if (!daysOnly && l.code) { const fs = ss.getSheetByName(f.tabs.f); if (fs && fs.getLastRow() >= FIRST_ROW) fs.getRange(FIRST_ROW, 5, fs.getLastRow() - FIRST_ROW + 1, 1).getValues().forEach(function (r) { if (String(r[0]).trim().toUpperCase() === l.code) out.chi++; }); }
  // z19 (kiểm toán P1 – xoá lứa): khoản thu bán gà loại đã liên kết (mã giao dịch) hoặc mang mã lứa, và ngày xuất hàng có số liệu
  if (!daysOnly && l.code) {
    out.thu = 0; out.sales = 0;
    if (l.cullTx) out.thu++;
    const fs2 = ss.getSheetByName(f.tabs.f);
    if (!l.cullTx && fs2 && fs2.getLastRow() >= FIRST_ROW) fs2.getRange(FIRST_ROW, 7, fs2.getLastRow() - FIRST_ROW + 1, 1).getValues().forEach(function (r) { if (String(r[0]).indexOf('[' + l.code + ']') >= 0) out.thu++; });
    const s = ss.getSheetByName(f.tabs.s);
    if (s) { const st = readDates_(ss, s); if (st.count) { const sv = s.getRange(FIRST_ROW, 2, st.count, 6).getValues(), to0 = l.end || '9999-12-31'; st.keys.forEach(function (k, i) { if (k && k >= l.start && k <= to0 && [0, 1, 4, 5].some(function (j) { const x = sv[i][j]; return x !== '' && x !== null && Number(x) !== 0; })) out.sales++; }); } }
  }
  const d = ss.getSheetByName(f.tabs.d); if (!d) return out;
  const dt = readDates_(ss, d); if (!dt.count) return out;
  const v = d.getRange(FIRST_ROW, 5, dt.count, 7).getValues(), to = l.end || '9999-12-31';
  dt.keys.forEach(function (k, i) { if (k && k >= l.start && k <= to && v[i].some(function (x) { return x !== '' && x !== null && Number(x) !== 0; })) { out.days++; if (!out.first) out.first = k; } });
  return out;
}
// Ngày trống chuồng sau khi dời ngày nhập: bỏ tuổi / còn lại / tỷ lệ (chỉ khi chưa có số liệu – đã kiểm tra trước)
function luaClear_(ss, farm, from, to) {
  const f = catRead_().farms.filter(function (x) { return x.code === farm; })[0]; if (!f) return;
  const d = ss.getSheetByName(f.tabs.d); if (!d) return;
  const dt = readDates_(ss, d), a = dt.rowOf[from], b = dt.rowOf[to]; if (!a || !b || b < a) return;
  d.getRange(a, 2, b - a + 1, 4).setValues(Array.from({ length: b - a + 1 }, function () { return ['', '', '', '']; }));
  d.getRange(a, 12, b - a + 1, 1).setValues(Array.from({ length: b - a + 1 }, function () { return ['']; }));
}
// Ghi / sửa / bỏ khoản thu bán gà loại của một lứa (z19 – kiểm toán P0/P1).
// KHOÁ liên kết = mã giao dịch riêng: lưu ở cột Q tab LỨA và ở GHI CHÚ (note) ô nội dung của dòng thu (đi theo dòng khi chèn / sắp xếp).
// KHÔNG dùng nội dung tự do làm khoá: dòng thu khác có chữ [mã lứa] (vd "Hoàn tiền cám [QN1-L2]") không bao giờ bị ghi đè.
// - Đã liên kết: tìm đúng MỘT dòng mang mã → sửa ngày / nội dung / tiền; tiền về 0 hoặc bỏ ngày kết thúc → xoá nội dung dòng đó (không xoá hàng).
// - Chưa liên kết: có dòng cũ nghi là tiền bán gà của lứa (chứa [mã lứa]) → KHÔNG ghi, trả danh sách để người dùng đối chiếu rồi chọn
//   opt.cullLink = số dòng cần nối, hoặc opt.cullNew = true để ghi dòng mới. Không có dòng nghi → ghi dòng mới + gắn mã.
// - Gửi lại cùng yêu cầu: tìm thấy dòng theo mã → sửa đúng dòng đó, không ghi trùng. Ghi xong đọc lại để đối chiếu hai nguồn.
const CULL_NOTE = 'TT2-GD:';
function cullThu_(ss, code, opt) {
  opt = opt || {};
  const l = catRead_().luas.filter(function (x) { return x.code === code; })[0];
  if (!l) return null;
  const f = catRead_().farms.filter(function (x) { return x.code === l.farm; })[0]; if (!f) return { error: 'không thấy trại ' + l.farm };
  const sh = ss.getSheetByName(f.tabs.f); if (!sh) return { error: 'không thấy tab "' + f.tabs.f + '" – hãy khôi phục tab rồi bấm Làm bù' };
  const tz = ss.getSpreadsheetTimeZone(), tag = '[' + code + ']', want = !!(l.end && Number(l.cullMoney) > 0);
  const text = 'Bán gà loại ' + (l.name || code) + (l.cullN ? ' (' + Number(l.cullN).toLocaleString('vi-VN') + ' con' + (l.cullKg ? ', ' + Number(l.cullKg).toLocaleString('vi-VN') + ' kg' : '') + ')' : '') + ' ' + tag;
  const last = sh.getLastRow(), n = last >= FIRST_ROW ? last - FIRST_ROW + 1 : 0;
  const vals = n ? sh.getRange(FIRST_ROW, 6, n, 3).getValues() : [], notes = n ? sh.getRange(FIRST_ROW, 7, n, 1).getNotes() : [];
  const noteOf = function (i) { return String(notes[i] && notes[i][0] || '').trim(); };
  const info = function (i) { return { row: FIRST_ROW + i, date: dateKeyAny_(vals[i][0], tz) || '', text: String(vals[i][1] || ''), amount: Math.round(Number(vals[i][2]) || 0) }; };
  let id = l.cullTx || '', row = 0;
  if (id) {
    const hit = []; for (let i = 0; i < n; i++) if (noteOf(i) === CULL_NOTE + id) hit.push(i);
    if (hit.length > 1) return { error: 'có ' + hit.length + ' dòng thu cùng mã giao dịch ' + id + ' (dòng ' + hit.map(function (i) { return FIRST_ROW + i; }).join(', ') + ') – hãy đối chiếu trong Sheet, giữ một dòng' };
    if (hit.length) {
      row = FIRST_ROW + hit[0];
      // z21 (P0-01): dòng mang mã nhưng nội dung không còn là tiền bán gà của lứa (bị ghi khoản khác vào) → DỪNG, không ghi đè
      const t0 = String(vals[hit[0]][1] || '').trim();
      if (t0 && t0.indexOf(tag) < 0) return { error: 'dòng ' + row + ' mang mã giao dịch ' + id + ' nhưng nội dung đã khác ("' + t0.slice(0, 60) + '") – không ghi đè. Hãy đối chiếu dòng này trong Sheet' };
    }
    else if (want && !opt.cullNew) return { conflict: [], lost: true, id: id, error: 'dòng thu bán gà loại đã liên kết (mã ' + id + ') không còn trong sổ' };
  } else if (want) {
    if (opt.cullLink) {
      const r = Math.floor(Number(opt.cullLink)), i = r - FIRST_ROW;
      if (!(i >= 0 && i < n) || !String(vals[i][1] || '').trim()) return { error: 'dòng ' + r + ' không phải khoản thu hợp lệ' };
      if (noteOf(i).indexOf(CULL_NOTE) === 0) return { error: 'dòng ' + r + ' đã liên kết với giao dịch khác' };
      // z21 (tái kiểm toán P0-02): đọc lại dưới khoá, so với BẢN CHỤP dòng người dùng đã thấy (ngày, nội dung, số tiền) + phải còn [mã lứa].
      // Lệch (máy khác sửa / sắp xếp lại sổ) → KHÔNG ghi, trả danh sách mới để chọn lại. Không đoán theo số dòng.
      const snap = opt.cullSnap, cur = info(i), norm = function (t) { return String(t == null ? '' : t).replace(/\s+/g, ' ').trim(); };
      const same = snap && typeof snap === 'object' && String(snap.date || '') === cur.date && norm(snap.text) === norm(cur.text) && Math.round(Number(snap.amount) || 0) === cur.amount;
      if (!same || cur.text.indexOf(tag) < 0) {
        const sus = []; for (let j = 0; j < n; j++) if (String(vals[j][1] || '').indexOf(tag) >= 0 && noteOf(j).indexOf(CULL_NOTE) !== 0) sus.push(info(j));
        return { conflict: sus, stale: true, error: snap ? 'dòng ' + r + ' đã thay đổi so với lúc chọn – chưa ghi, hãy chọn lại' : 'thiếu thông tin dòng đã chọn – hãy tải lại app rồi chọn lại' };
      }
      row = r;
    } else if (!opt.cullNew) {
      const sus = []; for (let i = 0; i < n; i++) if (String(vals[i][1] || '').indexOf(tag) >= 0 && noteOf(i).indexOf(CULL_NOTE) !== 0) sus.push(info(i));
      if (sus.length) return { conflict: sus };   // chưa ghi gì: chờ người dùng đối chiếu
    }
  }
  if (!want) {   // tiền về 0 / bỏ ngày kết thúc: bỏ khoản thu đã liên kết (xoá nội dung, giữ hàng như finClear)
    if (!row) return null;
    sh.getRange(row, 6, 1, 3).clearContent(); sh.getRange(row, 7).setNote('');
    cullTxSet_(ss, code, '');
    const keep = FARM_; farmSet_(l.farm); bumpGen_(['S']); farmSet_(keep);
    return { row: row, cleared: true, amount: 0 };
  }
  const isNew = !row;
  if (!row) row = cullFreeRow_(sh, lastRowOf_(sh, [6, 7, 8]) + 1);
  if (!id) id = 'BGL-' + code + '-' + Utilities.getUuid().replace(/-/g, '').slice(0, 10);
  const rng = sh.getRange(row, 6, 1, 3), amt = Math.round(Number(l.cullMoney));
  rng.setValues([[dateCell_(l.end, ss), lit_(text), amt]]); rng.setNumberFormats([['dd/MM/yyyy', 'General', '#,##0']]);
  sh.getRange(row, 7).setNote(CULL_NOTE + id);
  if (id !== l.cullTx) cullTxSet_(ss, code, id);
  SpreadsheetApp.flush();
  // đối chiếu hai nguồn: đọc lại dòng vừa ghi
  const back = sh.getRange(row, 6, 1, 3).getValues()[0], okBack = (dateKeyAny_(back[0], tz) || '') === l.end && Math.round(Number(back[2]) || 0) === amt && String(sh.getRange(row, 7).getNotes()[0][0] || '') === CULL_NOTE + id;
  const keep = FARM_; farmSet_(l.farm); bumpGen_(['S']); farmSet_(keep);
  if (!okBack) return { row: row, error: 'đọc lại dòng ' + row + ' không khớp danh mục lứa' };
  return { row: row, updated: !isNew, id: id, amount: amt, date: l.end };
}
// Ghi mã giao dịch vào cột Q tab LỨA và dựng lại danh mục
function cullTxSet_(ss, code, id) {
  const sh = catSheet_(ss, SHEET_LUA, LUA_HEAD), n = sh.getLastRow() - 1, v = n > 0 ? sh.getRange(2, 1, n, 1).getValues() : [];
  let row = 0; for (let i = 0; i < v.length; i++) if (String(v[i][0]).trim().toUpperCase() === code) { row = i + 2; break; }
  if (!row) return;
  if (String(sh.getRange(1, 17).getValue() || '').trim() === '') sh.getRange(1, 17).setValue(LUA_HEAD[16]);
  sh.getRange(row, 17).setValue(id);
  SpreadsheetApp.flush();
  const c = catBuild_(ss); catStore_(c);
}
/* Dòng ngày cho một lứa: tab số liệu ngày và tab xuất hàng của trại phải có sẵn một dòng cho mỗi ngày thì app mới ghi được.
 * - Thêm các ngày còn thiếu ở CUỐI tab, đến ngày kết thúc lứa (đang nuôi: ngày nhập + LUA_DAYS ngày). Ngày trống giữa hai lứa cũng được thêm (chỉ có ngày).
 * - Lứa MỚI: ở dòng ngày nhập gà ghi Còn lại = số gà nhập, cột Ngày tuổi đếm lại từ tuổi khi nhập. Không đụng số liệu đã nhập.
 * - Tab xuất hàng: thêm ngày từ ngày đẻ đầu (hoặc ngày nhập) kèm công thức thành tiền; dòng TỔNG (dòng 2) được nới tới dòng cuối. */
const LUA_DAYS = 640;   // ~21 tháng
function luaRows_(ss, code, isNew) {
  const c = catRead_(), l = c.luas.filter(function (x) { return x.code === code; })[0];
  if (!l || !isDate_(l.start)) return null;
  const f = c.farms.filter(function (x) { return x.code === l.farm; })[0]; if (!f) return null;
  const far = shiftKey_(l.start, LUA_DAYS - 1), soon = shiftKey_(todayVn_(), 60);   // lứa nuôi quá 640 ngày chưa kết thúc: luôn còn sẵn dòng cho 60 ngày tới
  const to = l.end || (far > soon ? far : soon), age0 = (Number(l.age) || 0) * 7, res = { d: 0, s: 0 };
  const lastKey = function (dt) { for (let i = dt.keys.length - 1; i >= 0; i--) if (dt.keys[i]) return { key: dt.keys[i], row: FIRST_ROW + i }; return { key: '', row: FIRST_ROW - 1 }; };
  const between = function (a, b) { const out = []; for (let k = a; k <= b; k = shiftKey_(k, 1)) out.push(k); return out; };
  // 1) tab số liệu ngày
  const d = ss.getSheetByName(f.tabs.d), s = ss.getSheetByName(f.tabs.s);
  // z19 (kiểm toán P1 – thiếu tab): thiếu tab bắt buộc thì báo lỗi rõ (không trả ok với 0 dòng)
  const miss = [d ? '' : f.tabs.d, s ? '' : f.tabs.s].filter(String);
  if (miss.length) throw new Error('không thấy tab ' + miss.map(function (x) { return '"' + x + '"'; }).join(', ') + ' – hãy khôi phục tab rồi bấm Làm bù');
  if (d) {
    const dt = readDates_(ss, d), last = lastKey(dt);
    const add = between(last.key ? shiftKey_(last.key, 1) : l.start, to);
    if (add.length) {
      const r0 = last.row + 1, n = add.length, ageOf = function (k) { return k >= l.start ? age0 + Math.round((Date.parse(k) - Date.parse(l.start)) / 86400000) : ''; };
      d.getRange(r0, 1, n, 2).setValues(add.map(function (k) { return [dateCell_(k, ss), ageOf(k)]; }));
      d.getRange(r0, 5, n, 1).setValues(add.map(function (k) { return [k >= l.start ? 0 : '']; }));
      d.getRange(r0, 3, n, 2).setFormulas(add.map(function (k, i) { const r = r0 + i; return k >= l.start ? ['=B' + r + '/7', k === l.start ? '' : '=D' + (r - 1) + '-E' + r] : ['', '']; }));
      d.getRange(r0, 12, n, 1).setFormulas(add.map(function (k, i) { const r = r0 + i; return [k >= l.start ? '=(F' + r + '+H' + r + '+I' + r + ')/(D' + r + '/100)' : '']; }));
      const si = add.indexOf(l.start); if (si >= 0 && l.birds) d.getRange(r0 + si, 4).setValue(l.birds);
      res.d = n;
    }
    if (isNew) {   // lứa mới HOẶC sửa ngày nhập / tuổi / số gà – ngày nhập gà đã có dòng (trại nuôi tiếp lứa sau trên cùng tab): đặt lại tuổi và số gà từ dòng đó
      const dt2 = readDates_(ss, d), r = dt2.rowOf[l.start];
      if (r && (!add.length || r < last.row + 1)) {
        const endRow = Math.min(last.row, dt2.rowOf[to] || last.row), n = endRow - r + 1;
        if (n > 0) {
          d.getRange(r, 2, n, 1).setValues(Array.from({ length: n }, function (_, i) { return [age0 + i]; }));
          d.getRange(r, 3, n, 1).setFormulas(Array.from({ length: n }, function (_, i) { return ['=B' + (r + i) + '/7']; }));
          if (n > 1) d.getRange(r + 1, 4, n - 1, 1).setFormulas(Array.from({ length: n - 1 }, function (_, i) { return ['=D' + (r + i) + '-E' + (r + i + 1)]; }));
          if (l.birds) d.getRange(r, 4).setValue(l.birds);
        }
      }
    }
  }
  // 2) tab xuất hàng
  if (s) {
    const st = readDates_(ss, s), last = lastKey(st), from = l.lay && l.lay >= l.start ? l.lay : l.start;
    const add = between(last.key ? shiftKey_(last.key, 1) : from, to);
    if (add.length) {
      const r0 = last.row + 1, n = add.length;
      s.getRange(r0, 1, n, 1).setValues(add.map(function (k) { return [dateCell_(k, ss)]; }));
      s.getRange(r0, 4, n, 1).setFormulas(add.map(function (k, i) { return ['=B' + (r0 + i) + '*C' + (r0 + i)]; }));
      s.getRange(r0, 8, n, 2).setFormulas(add.map(function (k, i) { const r = r0 + i; return ['=F' + r + '*G' + r, '=D' + r + '+H' + r]; }));
      const endRow = r0 + n - 1, hf = s.getRange(2, 1, 1, 9).getFormulas()[0];
      hf.forEach(function (fx, j) { const m = String(fx).match(/^=SUM\(([A-Z])3:([A-Z])(\d+)\)$/i); if (m && m[1].toUpperCase() === m[2].toUpperCase() && +m[3] < endRow) s.getRange(2, j + 1).setFormula('=SUM(' + m[1] + '3:' + m[1] + endRow + ')'); });
      res.s = n;
    }
  }
  if (res.d || res.s || isNew) { SpreadsheetApp.flush(); const keep = FARM_; farmSet_(l.farm); bumpGen_(); farmSet_(keep); }
  return res;
}
// Mỗi ngày một lần (lúc máy chủ phải đọc Sheet để dựng sổ Trang trại): bổ sung dòng ngày cho lứa mới nhất của trại → không bao giờ hết dòng để nhập
function rowsAuto_() {
  try {
    const p = PropertiesService.getScriptProperties(), k = fk_('rowsChk'), today = todayVn_();
    if (p.getProperty(k) === today) return;
    const lk = LockService.getScriptLock(); if (!lk.tryLock(3000)) return;
    try {
      const ls = catRead_().luas.filter(function (x) { return x.farm === FARM_; }), l = ls[ls.length - 1];
      if (l) luaRows_(SpreadsheetApp.getActiveSpreadsheet(), l.code, false);
      try { sessPurge_(null, ''); } catch (e) { /* dọn sau */ }   // phiên hết hạn: dọn mỗi ngày một lần ở đây, không bắt người đang đăng nhập phải chờ
      p.setProperty(k, today);   // Kiểm toán 09: chỉ đánh dấu đã làm SAU khi tạo dòng xong (lỗi thì lần đăng nhập sau thử lại)
    } finally { lk.releaseLock(); }
  } catch (e) { /* bỏ qua: lần đăng nhập sau thử lại */ }
}
/* So sánh lứa (Bước 5): đọc tab số liệu ngày của các trại được xem, gom theo lứa:
 * số gà còn lại = số gà nhập − chết/loại cộng dồn từ ngày nhập; tỷ lệ đẻ = (trắng + vỡ + huỷ) / gà còn lại (như app);
 * theo tuần tuổi: tỷ lệ đẻ trung bình của tuần. */
function luaStats_(who) {
  const ss = SpreadsheetApp.getActiveSpreadsheet(), c = catRead_(), keep = FARM_, out = [];
  c.farms.filter(function (f) { return farmOk_(who, f.code); }).forEach(function (f) {
    const luas = c.luas.filter(function (l) { return l.farm === f.code && isDate_(l.start); }); if (!luas.length) return;
    const sh = ss.getSheetByName(f.tabs.d); if (!sh) return;
    const dt = readDates_(ss, sh); if (!dt.count) return;
    const v = sh.getRange(FIRST_ROW, 1, dt.count, 11).getValues(), n = function (x) { const y = Number(x); return isFinite(y) && x !== '' ? y : 0; };
    luas.forEach(function (l) {
      const to = l.end || todayVn_(), age0 = (Number(l.age) || 0) * 7, wk = {};
      let left = Math.max(0, Math.floor(Number(l.birds) || 0)), deaths = 0, eggs = 0, lay = 0, feed = 0, days = 0, rateSum = 0, rateN = 0, firstEgg = '';
      dt.keys.forEach(function (k, i) {
        if (!k || k < l.start || k > to) return;
        const r = v[i], de = Math.min(n(r[4]), left); left -= de; deaths += de; days++;
        const e = n(r[5]) + n(r[7]), le = e + n(r[8]); eggs += e + n(r[6]); feed += n(r[9]);
        if (le > 0 && !firstEgg) firstEgg = k;
        if (le > 0 && left > 0) {
          const rate = le / left * 100, w = Math.floor((age0 + Math.round((Date.parse(k) - Date.parse(l.start)) / 864e5)) / 7);
          rateSum += rate; rateN++; lay += le;
          const o = wk[w] || (wk[w] = { s: 0, n: 0 }); o.s += rate; o.n++;
        }
      });
      const weeks = Object.keys(wk).map(Number).sort(function (a, b) { return a - b; }).map(function (w) { return [w, Math.round(wk[w].s / wk[w].n * 10) / 10]; });
      const peak = weeks.reduce(function (m, x) { return x[1] > m[1] ? x : m; }, [0, 0]);
      out.push({ code: l.code, farm: f.code, farmName: f.name, name: l.name, breed: l.breed, start: l.start, end: l.end, birds: Number(l.birds) || 0, left: left, days: days, deaths: deaths, eggs: eggs, feed: Math.round(feed), firstEgg: firstEgg, avgRate: rateN ? Math.round(rateSum / rateN * 10) / 10 : null, rateDays: rateN,   // tỷ lệ đẻ TB: chỉ ngày có trứng (Liam chốt 15/12) – rateDays = số ngày dùng để tính
        peakRate: peak[1] || null, peakWeek: peak[1] ? peak[0] : null, weeks: weeks, cullN: l.cullN, cullMoney: l.cullMoney });
    });
  });
  farmSet_(keep);
  return out;
}
/* GIÁ THAM KHẢO (giá trứng các trại khác, vd Liên Trường): tab chung cho mọi trại, lưu lâu dài để đối chiếu và dự đoán giá năm sau.
 * Cột: Ngày | Nguồn | Giá trắng | Giá đỏ | Ghi chú | Người nhập. Mỗi (ngày, nguồn) một dòng; ghi lại cùng ngày + nguồn thì sửa dòng cũ. */
const SHEET_PREF = 'GIÁ THAM KHẢO', PREF_HEAD = ['Ngày', 'Nguồn', 'Giá trắng', 'Giá đỏ', 'Ghi chú', 'Người nhập'];
function priceRefRead_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getSheetByName(SHEET_PREF); if (!sh || sh.getLastRow() < 2) return [];
  const tz = ss.getSpreadsheetTimeZone(), n = function (v) { const x = Number(v); return isFinite(x) && v !== '' && x > 0 ? Math.round(x) : 0; };
  return sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues().map(function (r) { return { date: isoOf_(r[0], tz), src: cleanText_(r[1], 40), w: n(r[2]), r: n(r[3]), note: cleanText_(r[4], 120) }; })
    .filter(function (x) { return x.date && x.src && (x.w || x.r); }).sort(function (a, b) { return a.date.localeCompare(b.date); });
}
function priceRefSet_(who, body) {
  const ss = SpreadsheetApp.getActiveSpreadsheet(), sh = catSheet_(ss, SHEET_PREF, PREF_HEAD), tz = ss.getSpreadsheetTimeZone();
  const list = (Array.isArray(body.rows) ? body.rows : []).slice(0, 2000), n = function (v) { const x = Number(v); return isFinite(x) && x > 0 && x < 100000 ? Math.round(x) : ''; };
  const last = sh.getLastRow(), cur = last >= 2 ? sh.getRange(2, 1, last - 1, 2).getValues() : [], at = {};
  cur.forEach(function (r, i) { const k = isoOf_(r[0], tz) + '|' + cleanText_(r[1], 40).toLowerCase(); if (k.length > 2) at[k] = i + 2; });
  let saved = 0, del = [];
  list.forEach(function (x) {
    const d = String(x.date || ''), src = cleanText_(x.src, 40); if (!isDate_(d) || !src) return;
    const k = d + '|' + src.toLowerCase(), row = at[k];
    if (x.del) { if (row) del.push(row); return; }
    const w = n(x.w), r = n(x.r); if (w === '' && r === '') return;
    const vals = [dateCell_(d, ss), lit_(src), w, r, lit_(cleanText_(x.note, 120)), lit_(who.name)];
    if (row) sh.getRange(row, 1, 1, 6).setValues([vals]); else { sh.appendRow(vals); at[k] = sh.getLastRow(); }
    saved++;
  });
  del.sort(function (a, b) { return b - a; }).forEach(function (r) { sh.deleteRow(r); });
  SpreadsheetApp.flush();
  return out_({ ok: true, saved: saved, deleted: del.length, rows: priceRefRead_() });
}
/** Chạy tay trong Apps Script nếu cần: bổ sung dòng ngày cho mọi lứa (không xoá / không ghi đè số liệu). */
function themDongNgay() {
  const ss = SpreadsheetApp.getActiveSpreadsheet(), out = [];
  catRead_().luas.forEach(function (l) { try { out.push(l.code + ': ' + JSON.stringify(luaRows_(ss, l.code, false))); } catch (e) { out.push(l.code + ': LỖI ' + (e && e.message || e)); } });
  Logger.log(out.join('\n'));
}
// Trại mới: tạo bộ tab theo mẫu của trại đầu tiên (giữ dòng tiêu đề + công thức dòng 1–2, bỏ dữ liệu)
function farmTabsMake_(ss, code) {
  const t = farmTabsDef_(code), src = catRead_().farms[0], st = src ? src.tabs : V1_TABS;
  [['d', st.d], ['s', st.s], ['f', st.f]].forEach(function (x) {
    if (ss.getSheetByName(t[x[0]])) return;
    const from = ss.getSheetByName(x[1]);
    if (!from) { ss.insertSheet(t[x[0]]); return; }
    const sh = from.copyTo(ss).setName(t[x[0]]);
    if (sh.getLastRow() >= FIRST_ROW) {
      const rg = sh.getRange(FIRST_ROW, 1, sh.getLastRow() - FIRST_ROW + 1, sh.getMaxColumns()); rg.clearContent();
      try { rg.clearNote(); } catch (e) { /* ghi chú ô không ảnh hưởng số liệu */ }   // không mang mã giao dịch bán gà loại của trại cũ sang trại mới
    }
  });
}

/**
 * KHỞI TẠO V2 – CHẠY MỘT LẦN trong Apps Script của Sheet MỚI (chọn hàm khoiTaoV2 → Chạy):
 *  1) tạo tab TRẠI (QN1) và LỨA (QN1-L1: nhập 05–17/06/2026, đẻ đầu 20/06/2026);
 *  2) CHÉP 4 tab của app V1 (số liệu ngày, xuất hàng, thu chi, xét nghiệm) từ Sheet "Gà Đẻ Trứng QB" sang (chỉ đọc Sheet cũ,
 *     tab nào đã có trong Sheet mới thì bỏ qua → chạy lại không chép đè).
 * App V1 vẫn chạy trên Sheet cũ như thường.
 */
function khoiTaoV2() {
  const ss = SpreadsheetApp.getActiveSpreadsheet(), log = [];
  const fs = catSheet_(ss, SHEET_FARMS, FARM_HEAD), ls = catSheet_(ss, SHEET_LUA, LUA_HEAD);
  if (fs.getLastRow() < 2) { const t = farmTabsDef_('QN1'); fs.appendRow(['QN1', 'Trang trại Quảng Ninh 1', '', '', t.d, t.s, t.f, t.l, '']); log.push('Đã tạo trại QN1'); }
  if (ls.getLastRow() < 2) { ls.appendRow(['QN1-L1', 'QN1', 'Lứa 1', 'CP-T1', dateCell_('2026-06-05', ss), dateCell_('2026-06-17', ss), 16, DEFAULT_FLOCK, '', dateCell_('2026-06-20', ss), '', '', '', '', 'Bắt đầu từ lúc nhập gà đầu tiên (Mua gà 1)']); log.push('Đã tạo lứa QN1-L1'); }
  let v1 = null; try { v1 = SpreadsheetApp.openById(V1_SHEET_ID); } catch (e) { log.push('KHÔNG mở được Sheet V1: ' + e.message); }
  if (v1) [V1_TABS.d, V1_TABS.s, V1_TABS.f, V1_TABS.l].forEach(function (name) {
    if (ss.getSheetByName(name)) { log.push('Đã có tab ' + name + ' – bỏ qua'); return; }
    const src = v1.getSheetByName(name);
    if (!src) { log.push('Sheet V1 không có tab ' + name); return; }
    src.copyTo(ss).setName(name); log.push('Đã chép tab ' + name + ' (' + src.getLastRow() + ' dòng)');
  });
  ss.getSheets().forEach(function (sh) { if (/^(Sheet1|Trang tính1|Trang tính 1)$/.test(sh.getName()) && sh.getLastRow() === 0 && ss.getSheets().length > 1) { ss.deleteSheet(sh); log.push('Đã xoá tab trống ' + sh.getName()); } });
  SpreadsheetApp.flush();
  ss.setActiveSheet(fs); ss.moveActiveSheet(1); ss.setActiveSheet(ls); ss.moveActiveSheet(2);
  const c = catBuild_(ss); catStore_(c);
  try { CacheService.getScriptCache().removeAll(['gen@QN1', 'genF@QN1', 'genS@QN1', 'genL@QN1']); } catch (e) { /* bỏ qua */ }
  log.push('Danh mục: ' + c.farms.length + ' trại, ' + c.luas.length + ' lứa');
  Logger.log(log.join('\n'));
}


/* ================= TỰ NẠP BẢN MỚI TỪ GITHUB ================= */
const GH_URL = APP_URL + 'Code.gs';   // Code.gs trên GitHub Pages
const GH_GIAY = 300;                  // 5 phút kiểm tra GitHub một lần
const GH_KHOA = 'ghCode';             // khoá đệm + bản tốt gần nhất (Script Properties)
let GH_MOD_ = undefined;              // undefined: chưa xét; null: dùng chính file này; object: bản từ GitHub

function ghTai_(etag) {   // tải Code.gs từ GitHub; chỉ nhận code có handle_ và SERVER_VERSION. Có etag: GitHub trả 304 (không đổi) → 'SAME', khỏi tải lại cả tệp
  try {
    const r = UrlFetchApp.fetch(GH_URL + '?t=' + Math.floor(Date.now() / 60000), { muteHttpExceptions: true, followRedirects: true, headers: etag ? { 'If-None-Match': etag } : {} });
    if (r.getResponseCode() === 304) return 'SAME';
    if (r.getResponseCode() !== 200) return null;
    const code = r.getContentText('UTF-8'), h = r.getHeaders ? r.getHeaders() : {};
    GH_ETAG_ = String(h.ETag || h.Etag || h.etag || '');
    return /function\s+handle_\s*\(/.test(code) && /SERVER_VERSION\s*=/.test(code) ? code : null;
  } catch (e) { return null; }
}
let GH_ETAG_ = '';
function ghVer_(code) { const m = String(code || '').match(/SERVER_VERSION\s*=\s*'([^']*)'/); return m ? m[1] : ''; }
function ghBien_(code) {   // biên dịch thành module riêng: tên hàm bên trong không đụng file đang chạy
  return new Function(code + '\n;return { doGetTrong_: doGetTrong_, doPostTrong_: doPostTrong_, bumpGen_: bumpGen_, v1sRun_: v1sRun_, capQuyenDrive: capQuyenDrive, SERVER_VERSION: SERVER_VERSION };')();
}
function ghCacheGet_() {
  try { const c = CacheService.getScriptCache(), n = Number(c.get(GH_KHOA + '#n')); if (!n) return null; const keys = []; for (let i = 0; i < n; i++) keys.push(GH_KHOA + '#' + i); const m = c.getAll(keys); let s = ''; for (let i = 0; i < n; i++) { if (m[keys[i]] == null) return null; s += m[keys[i]]; } return s; } catch (e) { return null; }
}
function ghDaXem_() { try { CacheService.getScriptCache().put(GH_KHOA + '#xem', '1', GH_GIAY); } catch (e) { /* bỏ qua */ } }
function ghCachePut_(code) {   // code rỗng = "GitHub trùng bản này". Giữ 6 giờ; cứ 5 phút hỏi GitHub một lần (dấu '#xem')
  try { const put = {}, size = 30000; let n = 0; for (let i = 0; i < code.length; i += size) put[GH_KHOA + '#' + (n++)] = code.slice(i, i + size); put[GH_KHOA + '#n'] = String(n || -1); put[GH_KHOA + '#nen'] = SERVER_VERSION; if (GH_ETAG_) put[GH_KHOA + '#etag'] = GH_ETAG_; CacheService.getScriptCache().putAll(put, 21600); ghDaXem_(); } catch (e) { /* bỏ qua */ }
}
function ghCat_(code) {   // bản tốt gần nhất: mỗi phần ≤ 2.500 ký tự (dưới giới hạn 9 KB/khoá)
  const p = PropertiesService.getScriptProperties(), old = Number(p.getProperty(GH_KHOA + '#n')) || 0, put = {}, size = 2500;
  let n = 0; for (let i = 0; i < code.length; i += size) put[GH_KHOA + '#' + (n++)] = code.slice(i, i + size);
  put[GH_KHOA + '#n'] = String(n); p.setProperties(put, false);
  for (let i = n; i < old; i++) p.deleteProperty(GH_KHOA + '#' + i);
}
function ghDocCat_() {
  const p = PropertiesService.getScriptProperties().getProperties(), n = Number(p[GH_KHOA + '#n']) || 0;   // một lần đọc (trước đây hơn 60 lần, mỗi 5 phút làm một yêu cầu chậm vài giây)
  let s = ''; for (let i = 0; i < n; i++) s += p[GH_KHOA + '#' + i] || '';
  return n ? s : null;
}
// Trả về module bản GitHub nếu khác bản đang dán, hoặc null để chạy chính file này.
function ghMod_(epTai) {
  if (GH_MOD_ !== undefined && !epTai) return GH_MOD_;
  let code = null;
  if (!epTai) {
    let c = null, st = {}; try { c = CacheService.getScriptCache(); st = c.getAll([GH_KHOA + '#n', GH_KHOA + '#xem', GH_KHOA + '#etag', GH_KHOA + '#nen']) || {}; } catch (e) { st = {}; }
    const same = st[GH_KHOA + '#n'] === '-1' && st[GH_KHOA + '#nen'] === SERVER_VERSION;   // GitHub trùng đúng bản đang dán này
    code = same ? null : ghCacheGet_();
    if (code && ghVer_(code) === SERVER_VERSION) code = null;   // vừa dán đúng bản này vào Apps Script
    if (same || code) {
      if (st[GH_KHOA + '#xem']) { if (same) return (GH_MOD_ = null); }
      else {   // quá 5 phút: hỏi GitHub có bản mới không; không đổi (hoặc GitHub lỗi) thì dùng tiếp bản đang có
        const moi = ghTai_(st[GH_KHOA + '#etag'] || '');
        if (moi && moi !== 'SAME' && moi !== code && ghVer_(moi) !== SERVER_VERSION) {
          try { const m = ghBien_(moi); ghCachePut_(moi); if (moi !== ghDocCat_()) ghCat_(moi); return (GH_MOD_ = m); } catch (e) { /* bản GitHub lỗi: dùng tiếp */ }
        }
        if (moi && moi !== 'SAME' && ghVer_(moi) === SERVER_VERSION) { ghCachePut_(''); return (GH_MOD_ = null); }
        ghDaXem_();
        if (same) return (GH_MOD_ = null);
      }
    }
  }
  if (!code) {
    const moi = ghTai_();
    if (moi && ghVer_(moi) === SERVER_VERSION) { ghCachePut_(''); return (GH_MOD_ = null); }   // GitHub = bản đang dán
    if (moi) { try { const m = ghBien_(moi); ghCachePut_(moi); if (moi !== ghDocCat_()) ghCat_(moi); return (GH_MOD_ = m); } catch (e) { /* bản GitHub lỗi */ } }
    code = ghDocCat_();   // GitHub lỗi: dùng bản tốt gần nhất (nếu khác bản đang dán)
    if (!code || ghVer_(code) === SERVER_VERSION) { ghCachePut_(''); return (GH_MOD_ = null); }
    ghCachePut_(code);
  }
  try { return (GH_MOD_ = ghBien_(code)); } catch (e) { return (GH_MOD_ = null); }
}
function doGet(e) { let m = null; try { m = ghMod_(); } catch (err) { m = null; } return m ? m.doGetTrong_(e) : doGetTrong_(e); }
function doPost(e) { let m = null; try { m = ghMod_(); } catch (err) { m = null; } return m ? m.doPostTrong_(e) : doPostTrong_(e); }

// Chạy MỘT LẦN (và khi bản mới cần thêm quyền): cấp quyền Sheet, Drive, tải từ GitHub.
function capQuyen() {
  if (ScriptApp.requireAllScopes) ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);
  SpreadsheetApp.getActiveSpreadsheet(); UrlFetchApp.getRequest(GH_URL);
  let drive = ''; try { drive = 'OK – thư mục ' + labFolder_().getName(); } catch (e) { drive = 'CHƯA ĐƯỢC – ' + e.message; }
  const m = ghMod_(true);
  Logger.log('Đã cấp quyền. Lưu phiếu xét nghiệm (Drive): ' + drive);
  Logger.log('Bản đang dán: ' + SERVER_VERSION + ' · đang chạy: ' + (m ? m.SERVER_VERSION + ' (từ GitHub)' : SERVER_VERSION));
}
// QUÊN MẬT KHẨU: chọn hàm này → Chạy. Mật khẩu của tài khoản Quản trị đầu tiên trở về "admin"
// (đăng nhập xong app sẽ bắt đổi). Tài khoản khác giữ nguyên. Nhật ký thực thi ghi tên các tài khoản.
function datLaiMatKhau() {
  const list = usersLoad_().slice(), ad = list.find(function (u) { return u.role === 'admin'; });
  // Mật khẩu tạm NGẪU NHIÊN (chỉ hiện trong nhật ký chạy này), không dùng "admin" ai cũng biết. Đăng nhập xong app bắt đổi ngay.
  const tmp = 'tam' + String(Math.floor(100000 + Math.random() * 900000));
  if (!ad) { const u = userMake_('Quản trị', 'admin', tmp); u.def = 1; list.unshift(u); usersSave_(list); Logger.log('Đã tạo tài khoản Quản trị, mật khẩu tạm: ' + tmp); return; }
  list.forEach(function (u) { if (u !== ad && u.hash === passHash_(u.salt, tmp)) { u.salt = newSalt_(); u.hash = passHash_(u.salt, newSalt_()); delete u.pv; } });
  ad.salt = newSalt_(); ad.hash = passHash_(ad.salt, tmp); pvSet_(ad, tmp); ad.def = 1; usersSave_(list);
  Logger.log('Mật khẩu của "' + ad.name + '" đã đặt lại thành mật khẩu tạm: ' + tmp + '  (đăng nhập rồi đổi ngay)');
  Logger.log('Các tài khoản: ' + list.map(function (u) { return u.name + ' (' + ({ admin: 'Quản trị', mgr: 'Quản lý', viewer: 'Chỉ xem', entry: 'Nhập liệu' }[u.role] || u.role) + ')'; }).join(', '));
}
// Tải ngay bản mới nhất từ GitHub (không chờ 5 phút).
function napLaiNgay() {
  try { CacheService.getScriptCache().remove(GH_KHOA + '#n'); } catch (e) { /* bỏ qua */ }
  const m = ghMod_(true);
  Logger.log('Đang chạy máy chủ bản ' + (m ? m.SERVER_VERSION + ' (từ GitHub)' : SERVER_VERSION + ' (bản đang dán, trùng GitHub)'));
}



/* ================= z40: CHÉP SỐ LIỆU QN1 SANG APP V1 (một chiều V2 → V1) =================
 * Liam 22/12/2026: "từ bây giờ copy của V2 sang V1" – nhập ở V2 thì tự chép sang Sheet V1; V1 vẫn nhập được bình thường.
 * - Chỉ trại QN1, chỉ số liệu có ngày từ V1S_FROM (22/12/2026). Số liệu cũ ở V1 không đụng tới.
 * - Chép NGAY sau mỗi lần lưu ở V2 (trong khoá ghi); lỗi thì việc lưu ở V2 vẫn thành công; lần lưu sau hoặc lần đối chiếu ~23h30 mỗi ngày chép bù.
 * - Chỉ chép phần V2 vừa ĐỔI so với lần chép trước (dấu lưu ở tab ẩn "ĐỒNG BỘ V1") → số Liam tự nhập ở V1 không bị ghi đè
 *   trừ khi chính ô đó vừa được sửa ở V2 (khi đó lấy V2).
 * - Thu chi: chỉ thêm / xoá những dòng do chính nó chép sang (dòng V1 giống hệt đã có thì nhận làm của mình, không thêm trùng).
 * - Bật/tắt: chạy hàm batChepSangV1 / tatChepSangV1 trong Apps Script (chưa bật thì không làm gì).
 */
const V1S_FROM = '2026-12-22', V1S_TAB = 'ĐỒNG BỘ V1', V1S_HEAD = ['Nhóm', 'Khoá', 'Dấu', 'Dòng V1', 'Lúc'];
const V1S_URL = 'https://script.google.com/macros/s/AKfycbxNbYo0YMbfCsG1GoBdvtncz279UPouKSNoUYqxB379zQAQ85tnN5bJWfofAs1whSongw/exec';   // máy chủ V1 (báo app V1 tải lại số mới)
const V1S_DCOLS = [COL.deaths, COL.white, COL.red, COL.broken, COL.huy, COL.notes, COL.by];
const V1S_SCOLS = [2, 3, 5, 6, 7];   // xuất hàng: số lượng trắng, giá trắng, vỡ, số lượng đỏ, giá đỏ (D, H, I là công thức)
let V1S_V1_ = null;   // cho kiểm thử: Sheet V1 giả
function v1sOn_() { return PropertiesService.getScriptProperties().getProperty('v1sync') !== 'off'; }   // máy chủ o (Liam 22/12 duyệt bật): BẬT sẵn, không cần chạy batChepSangV1; tắt bằng tatChepSangV1
function v1sOpen_() { return V1S_V1_ || SpreadsheetApp.openById(V1_SHEET_ID); }
function v1sNorm_(v, tz) { if (v instanceof Date) return Utilities.formatDate(v, tz, 'yyyy-MM-dd'); if (v === null || v === undefined) return ''; return typeof v === 'number' ? v : String(v).replace(/\s+/g, ' ').trim(); }
function v1sState_(ss) {
  let sh = ss.getSheetByName(V1S_TAB);
  if (!sh) { sh = ss.insertSheet(V1S_TAB); sh.getRange(1, 1, 1, V1S_HEAD.length).setValues([V1S_HEAD]); try { sh.hideSheet(); } catch (e) { /* bỏ qua */ } }
  const n = Math.max(0, sh.getLastRow() - 1), map = {};
  const t = function (v) { return String(v).replace(/^'/, ''); };   // dấu ' đầu ô (giữ dạng chữ) – Sheet thật tự bỏ, Sheet giả thì không
  if (n) sh.getRange(2, 1, n, 4).getValues().forEach(function (r) { if (r[0] !== '' && r[1] !== '') { const g = String(r[0]), k = t(r[1]); map[g + '|' + k] = { g: g, k: k, sig: t(r[2]), row: Number(r[3]) || 0 }; } });
  return { sh: sh, map: map, dirty: false };
}
function v1sStateSave_(st) {
  if (!st.dirty) return;
  const rows = Object.keys(st.map).sort().map(function (k) { const x = st.map[k]; return [x.g, "'" + x.k, "'" + x.sig, x.row || '', x.at || '']; });
  const old = Math.max(0, st.sh.getLastRow() - 1);
  // ghi đè trước, xoá phần thừa sau: bị ngắt giữa chừng cũng không mất dấu đã chép
  if (rows.length) st.sh.getRange(2, 1, rows.length, V1S_HEAD.length).setValues(rows);
  if (old > rows.length) st.sh.getRange(2 + rows.length, 1, old - rows.length, V1S_HEAD.length).clearContent();
  st.dirty = false;
}
function v1sPut_(st, g, k, sig, row) { st.map[g + '|' + k] = { g: g, k: k, sig: sig, row: row || 0, at: new Date() }; st.dirty = true; }
// dòng theo ngày (sổ Trang trại, Xuất hàng): ngày ISO → số dòng
function v1sRows_(sh, tz) { const n = Math.max(0, sh.getLastRow() - FIRST_ROW + 1), rows = {}; if (n) sh.getRange(FIRST_ROW, 1, n, 1).getValues().forEach(function (r, i) { const k = dateKeyAny_(r[0], tz); if (k && !rows[k]) rows[k] = FIRST_ROW + i; }); return rows; }
// chép các ô theo ngày: chỉ ngày V2 vừa đổi; ô công thức ở V1 giữ nguyên
function v1sByDate_(g, a, b, cols, st, tza, tzb, log) {
  const ra = v1sRows_(a, tza), rb = v1sRows_(b, tzb), days = Object.keys(ra).filter(function (d) { return d >= V1S_FROM; }).sort();
  if (!days.length) return 0;
  const r0 = ra[days[0]], r1 = ra[days[days.length - 1]], w = Math.max.apply(null, cols);
  const va = a.getRange(r0, 1, r1 - r0 + 1, w).getValues(), fa = a.getRange(r0, 1, r1 - r0 + 1, w).getFormulas();
  let n = 0;
  days.forEach(function (d) {
    const i = ra[d] - r0, vals = cols.map(function (c) { return fa[i][c - 1] ? '=' : v1sNorm_(va[i][c - 1], tza); }), sig = JSON.stringify(vals), old = st.map[g + '|' + d];
    if (old && old.sig === sig) return;
    if (!old && vals.every(function (v) { return v === '' || v === '='; })) { v1sPut_(st, g, d, sig, rb[d]); return; }   // ngày trống ở V2: không xoá số đã nhập ở V1
    const rowB = rb[d];
    if (!rowB) { log.push(g + ': V1 chưa có dòng ngày ' + d); return; }
    const cur = b.getRange(rowB, 1, 1, w), cv = cur.getValues()[0], cf = cur.getFormulas()[0];
    cols.forEach(function (c, j) {
      if (vals[j] === '=' || cf[c - 1]) return;   // công thức: mỗi bên tự tính
      const nv = va[i][c - 1];
      if (v1sNorm_(cv[c - 1], tzb) === vals[j]) return;
      b.getRange(rowB, c).setValue(typeof nv === 'string' ? lit_(nv) : nv); n++;
    });
    if (g === 'S') [[4, '=B{r}*C{r}', 3], [8, '=F{r}*G{r}', 7], [9, '=D{r}+H{r}', 3]].forEach(function (x) {   // ngày có giá mà V1 chưa có công thức thành tiền
      if (!cf[x[0] - 1] && cv[x[0] - 1] === '' && va[i][x[2] - 1] !== '') b.getRange(rowB, x[0]).setFormula(x[1].replace(/\{r\}/g, rowB));
    });
    v1sPut_(st, g, d, sig, rowB);
  });
  return n;
}
// thu chi: so theo "dấu" của dòng (ngày, nội dung, số tiền, mục, lứa); chỉ thêm/xoá dòng do chính nó chép
function v1sFin_(a, b, st, tza, tzb, ssb, log) {
  let n = 0;
  [['C', [1, 2, 3, 4, 5]], ['T', [6, 7, 8]]].forEach(function (spec) {
    const g = spec[0], cols = spec[1], w = cols[cols.length - 1], c0 = cols[0];
    const read = function (sh, tz) {
      const m = Math.max(0, sh.getLastRow() - FIRST_ROW + 1), out = [];
      if (m) sh.getRange(FIRST_ROW, 1, m, w).getValues().forEach(function (r, i) { const d = dateKeyAny_(r[c0 - 1], tz); if (!d || d < V1S_FROM || r[c0 + 1] === '' || r[c0 + 1] === null) return; const x = r.slice(); x[c0 - 1] = d; out.push({ row: FIRST_ROW + i, r: x, fp: '' }); });
      out.forEach(function (o) { o.fp = cols.map(function (c, j) { const v = o.r[c - 1]; return j === 0 ? v : j === 2 ? Math.round(Number(v) || 0) : String(v == null ? '' : v).replace(/\s+/g, ' ').trim().toLowerCase(); }).join('¦'); });
      return out;
    };
    const A = read(a, tza), B = read(b, tzb), want = {}, cnt = {};
    A.forEach(function (o) { cnt[o.fp] = (cnt[o.fp] || 0) + 1; want[o.fp + '#' + cnt[o.fp]] = o; });
    const mine = {}; Object.keys(st.map).forEach(function (k) { const x = st.map[k]; if (x.g === g) mine[x.k] = x; });
    const claimed = {}; Object.keys(mine).forEach(function (k) { claimed[mine[k].row] = 1; });
    const fpOfRow = {}; B.forEach(function (o) { fpOfRow[o.row] = o.fp; });
    // 1) dòng V2 đã xoá / sửa → xoá dòng tương ứng ở V1 (chỉ xoá nội dung, như nút Xoá của app V1)
    Object.keys(mine).forEach(function (k) {
      if (want[k]) return;
      const x = mine[k], f = k.replace(/#\d+$/, '');
      let row = fpOfRow[x.row] === f ? x.row : 0;
      if (!row) { const o = B.filter(function (o) { return o.fp === f && !claimed[o.row]; })[0]; if (o) row = o.row; }
      if (row) { b.getRange(row, c0, 1, cols.length).clearContent(); delete fpOfRow[row]; n++; } else log.push('thu chi: không thấy ở V1 dòng cần xoá ' + f);
      delete claimed[x.row]; delete st.map[g + '|' + k]; st.dirty = true;
    });
    // 2) dòng V2 mới → thêm cuối bảng V1 (V1 đã có dòng giống hệt chưa ai nhận thì nhận luôn, không thêm trùng)
    let last = lastRowOf_(b, g === 'C' ? [1, 2, 3] : [6, 7, 8]);
    Object.keys(want).sort().forEach(function (k) {
      if (mine[k]) return;
      const o = want[k], f = o.fp, same = B.filter(function (y) { return y.fp === f && !claimed[y.row] && fpOfRow[y.row] === f; })[0];
      if (same) { claimed[same.row] = 1; v1sPut_(st, g, k, f, same.row); return; }
      last++;   // dòng V1 vừa có người ghi (nhập thẳng ở app V1 cùng lúc), hoặc còn ghi chú mã bán gà loại → bỏ qua, không ghi đè
      for (let t = 0; t < 200; t++) { if (g === 'T') last = cullFreeRow_(b, last); if (b.getRange(last, c0, 1, 3).getValues()[0].every(function (v) { return v === '' || v === null; })) break; last++; }
      const row = last, vals = cols.map(function (c, j) { const v = o.r[c - 1]; return j === 0 ? dateCell_(v, ssb) : j === 2 ? Math.round(Number(v) || 0) : lit_(cleanText_(v, 200)); });
      const rg = b.getRange(row, c0, 1, cols.length);
      rg.setValues([vals]); fmtSafe_(rg, [cols.map(function (c, j) { return j === 0 ? 'dd/MM/yyyy' : j === 2 ? '#,##0' : 'General'; })]);
      claimed[row] = 1; v1sPut_(st, g, k, f, row); n++;
    });
  });
  return n;
}
// xét nghiệm: theo Mã, chỉ phiếu có ngày lấy mẫu từ V1S_FROM
function v1sLab_(a, b, st, tza, tzb, ssb, log) {
  const W = LAB_HEAD.length, read = function (sh, tz) { const m = Math.max(0, sh.getLastRow() - 1); return m ? sh.getRange(2, 1, m, W).getValues().map(function (r, i) { return { row: 2 + i, r: r, id: String(r[0] || '').trim(), d: dateKeyAny_(r[1], tz) || '' }; }) : []; };
  const A = read(a, tza).filter(function (o) { return o.id && o.d >= V1S_FROM; }), B = read(b, tzb), rowOf = {}, seen = {};
  B.forEach(function (o) { if (o.id && !rowOf[o.id]) rowOf[o.id] = o.row; });
  let n = 0, add = b.getLastRow();
  A.forEach(function (o) {
    seen[o.id] = 1;
    const sig = JSON.stringify(o.r.map(function (v) { return v1sNorm_(v, tza); })), old = st.map['L|' + o.id];
    if (old && old.sig === sig) return;
    const vals = o.r.map(function (v) { return v instanceof Date ? dateCell_(Utilities.formatDate(v, tza, 'yyyy-MM-dd'), ssb) : (typeof v === 'string' ? lit_(v) : v); });
    const row = rowOf[o.id] || ++add;
    b.getRange(row, 1, 1, W).setValues([vals]); rowOf[o.id] = row; n++;
    v1sPut_(st, 'L', o.id, sig, row);
  });
  Object.keys(st.map).forEach(function (k) {
    const x = st.map[k]; if (x.g !== 'L' || seen[x.k]) return;
    // phiếu đã xoá ở V2 (hoặc đổi ngày lấy mẫu về trước mốc) → xoá ở V1
    const ids = b.getLastRow() > 1 ? b.getRange(2, 1, b.getLastRow() - 1, 1).getValues() : [];
    for (let i = ids.length - 1; i >= 0; i--) if (String(ids[i][0]).trim() === x.k) { b.getRange(2 + i, 1, 1, W).clearContent(); n++; break; }   // như nút Xoá của app: chỉ xoá nội dung
    delete st.map[k]; st.dirty = true;
  });
  return n;
}
// đợt bán (cột K–O tab Xuất hàng): theo số dòng; lần đầu chỉ ghi dấu (đợt cũ hai bên đã giống nhau), sau đó chép đợt V2 vừa đổi
function v1sPeriods_(a, b, st, log) {
  const m = Math.max(0, a.getLastRow() - FIRST_ROW + 1); if (!m) return 0;
  const va = a.getRange(FIRST_ROW, 11, m, 5).getValues(), fa = a.getRange(FIRST_ROW, 11, m, 5).getFormulas();
  const first = !Object.keys(st.map).some(function (k) { return st.map[k].g === 'P'; });
  let n = 0;
  va.forEach(function (r, i) {
    const row = FIRST_ROW + i, x = r.map(function (v, j) { return fa[i][j] || v1sNorm_(v, 'Asia/Ho_Chi_Minh'); }), sig = JSON.stringify(x), old = st.map['P|' + row];
    if (old ? old.sig === sig : x.every(function (v) { return v === ''; })) return;
    if (!first) {
      b.getRange(row, 11, 1, 2).setValues([[r[0], typeof r[1] === 'string' ? lit_(r[1]) : r[1]]]);
      [2, 3].forEach(function (j) { const rg = b.getRange(row, 11 + j); if (fa[i][j]) rg.setFormula(fa[i][j]); else rg.setValue(r[j]); });
      b.getRange(row, 15).setValue(typeof r[4] === 'string' ? lit_(r[4]) : r[4]); n++;
    }
    v1sPut_(st, 'P', String(row), sig, row);
  });
  return n;
}
// Máy chủ t: chép sang V1 mất 10–20 giây nên KHÔNG giữ khoá ghi suốt lúc chép (trước đây ai lưu đúng lúc đó phải chờ).
// Thay bằng cờ "đang chép" trong bộ đệm, đặt / bỏ dưới khoá ghi (giữ vài mili giây): không bao giờ có hai lượt chép chạy cùng lúc.
// Máy khác lưu trong lúc đang chép: việc chờ (v1sDue) còn nguyên, lượt đang chạy chép tiếp ngay sau đó.
const V1S_BUSY = 'v1sBusy';
let V1S_HELD_ = false;
function v1sLocked_(ms, f) { const lk = LockService.getScriptLock(), had = lk.hasLock(); if (!had) { try { lk.waitLock(ms); } catch (e) { return null; } } try { return f(); } catch (e) { return null; } finally { if (!had) lk.releaseLock(); } }
function v1sClaim_() { return v1sLocked_(20000, function () { try { const c = CacheService.getScriptCache(); if (c.get(V1S_BUSY)) return false; c.put(V1S_BUSY, '1', 390); } catch (e) { /* bộ đệm lỗi: vẫn chép */ } return true; }) === true; }   // 390 giây: quá giới hạn 6 phút của Google, lượt chép bị ngắt giữa chừng thì cờ tự hết
function v1sFree_() { try { CacheService.getScriptCache().remove(V1S_BUSY); } catch (e) { /* tự hết hạn */ } }
// chạy chép: nhóm 'F' (sổ Trang trại), 'X' (Xuất hàng + đợt), 'M' (Thu chi), 'S' (X + M), 'L' (xét nghiệm), 'all'
function v1sRun_(what, force) {
  if (V1S_HELD_) return v1sRunNow_(what, force);
  if (!force && !v1sOn_()) return { ok: true, n: 0, log: [], off: 1 };
  if (!v1sClaim_()) return { ok: true, n: 0, log: [], busy: 1 };
  V1S_HELD_ = true;
  try { return v1sRunNow_(what, force); } finally { V1S_HELD_ = false; v1sFree_(); }
}
function v1sRunNow_(what, force) {
  const res = { ok: true, n: 0, log: [] }, at0 = Date.now();
  if (!force && !v1sOn_()) { res.off = 1; return res; }
  // chưa có bộ hẹn giờ 23h30 (cần dán Code.gs + chạy batChepSangV1): lần chép đầu tiên mỗi ngày đối chiếu cả 4 sổ để bù chỗ sót / sửa thẳng trong Sheet
  const pv = PropertiesService.getScriptProperties(), day = todayVn_();
  if (what !== 'all' && pv.getProperty('v1sAll') !== day && !v1sTried_()) { what = 'all'; v1sTry_(); }
  const keep = FARM_; farmSet_('QN1'); let st = null;
  try {
    const ssa = SpreadsheetApp.getActiveSpreadsheet(); st = v1sState_(ssa);   // tạo tab trước: mở V1 lỗi vẫn ghi được lý do vào ô G1
    const ssb = v1sOpen_(), tza = ssa.getSpreadsheetTimeZone(), tzb = ssb.getSpreadsheetTimeZone(), kinds = [];
    const pair = function (na, nb) { const a = ssa.getSheetByName(na), b = ssb.getSheetByName(nb); if (!a || !b) res.log.push('thiếu tab ' + (a ? 'V1 ' + nb : 'V2 ' + na)); return a && b ? [a, b] : null; };
    const all = what === 'all';
    if (all || what === 'F') { const p = pair(SHEET_NAME, V1_TABS.d); if (p) { const k = v1sByDate_('F', p[0], p[1], V1S_DCOLS, st, tza, tzb, res.log); res.n += k; if (k) kinds.push('F'); } }
    if (all || what === 'S' || what === 'X' || what === 'M') {   // X: Xuất hàng + đợt, M: Thu chi, S: cả hai (việc chờ do bản cũ để lại)
      let k = 0; const p = what === 'M' ? null : pair(SHEET_SALES, V1_TABS.s); if (p) { k += v1sByDate_('S', p[0], p[1], V1S_SCOLS, st, tza, tzb, res.log); k += v1sPeriods_(p[0], p[1], st, res.log); }
      const q = what === 'X' ? null : pair(SHEET_FIN, V1_TABS.f); if (q) k += v1sFin_(q[0], q[1], st, tza, tzb, ssb, res.log);
      res.n += k; if (k) kinds.push('S');
    }
    if (all || what === 'L') { const p = pair(SHEET_LAB, V1_TABS.l); if (p) { const k = v1sLab_(p[0], p[1], st, tza, tzb, ssb, res.log); res.n += k; if (k) kinds.push('L'); } }
    if (res.n) { SpreadsheetApp.flush(); v1sBump_(kinds); }
    v1sStateSave_(st);
    if (all && !res.log.some(function (x) { return /^thiếu tab/.test(x); })) pv.setProperty('v1sAll', day);
  } catch (e) { res.ok = false; res.log.push('LỖI: ' + (e && e.message || e)); }
  finally { try { if (st) v1sStateSave_(st); } catch (e) { /* lần sau đối chiếu lại */ } farmSet_(keep); }   // lỗi giữa chừng vẫn ghi dấu phần đã chép
  try { if (st && !V1S_V1_) st.sh.getRange(1, 7, 1, 2).setValues([['Lần chép gần nhất', Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'dd/MM/yyyy HH:mm:ss') + ' · ' + what + ' · ' + (res.ok ? 'xong, ' + res.n + ' ô/dòng' : 'LỖI') + (res.log.length ? ' · ' + res.log.slice(0, 3).join(' | ') : '')]]); } catch (e) { /* bỏ qua */ }
  try { PropertiesService.getScriptProperties().setProperty('v1syncLast', JSON.stringify({ at: new Date().toISOString(), what: what, ok: res.ok, n: res.n, ms: Date.now() - at0, log: res.log.slice(0, 5) })); } catch (e) { /* bỏ qua */ }
  return res;
}
// báo máy chủ V1 đổi "đời" bộ nhớ đệm → app V1 thấy số mới ngay (V1 chưa có thao tác này thì app V1 thấy sau tối đa 6 giờ)
function v1sBump_(kinds) {
  if (V1S_V1_) return;
  try { UrlFetchApp.fetch(V1S_URL, { method: 'post', contentType: 'text/plain', payload: JSON.stringify({ action: 'v2Bump', kinds: kinds }), muteHttpExceptions: true, followRedirects: true }); } catch (e) { /* bỏ qua */ }
}
// sau mỗi lần ghi ở V2 (gọi trong khoá ghi): lỗi thì bỏ qua, lần sau chép bù
function v1sAfterWrite_(action, finAct) {
  if (FARM_ !== 'QN1' || !v1sOn_() || action === 'tcCfgSet' || action === 'dupOkAdd') return;
  try { if (v1sRun_(v1sKind_(action, finAct)).busy) v1sDueAdd_(action, finAct); } catch (e) { /* bỏ qua */ }   // đang có lượt chép khác: để lại cho lượt đó chép tiếp
}
// ----- Chép ở nền: mở Sheet V1 + ghi + báo máy chủ V1 mất vài giây, nên app mới (gửi v1bg) lưu xong là được trả lời ngay,
// rồi app tự gọi 'v1Push' (gửi được cả khi vừa đóng app). Lỡ thì máy đang mở app khác gọi hộ (cờ v1 trong 'subs'), cuối cùng là lần đối chiếu ~23h30.
let V1BG_ = false;
const V1S_DUE = 'v1sDue';
function v1sHas_(who, action) { return FARM_ === 'QN1' && !(who && who.role === 'entry') && ['tcCfgSet', 'dupOkAdd', 'setConfig', 'rejectSub', 'labVerify', 'labSo'].indexOf(action) < 0 && v1sOn_(); }   // các thao tác này không đổi số liệu trong sổ
function v1sDueGet_() { try { return JSON.parse(CacheService.getScriptCache().get(V1S_DUE) || 'null'); } catch (e) { return null; } }
function v1sDuePut_(d) { try { CacheService.getScriptCache().put(V1S_DUE, JSON.stringify(d), 21600); } catch (e) { /* lần 23h30 chép bù */ } }
function v1sKind_(action, finAct) { return /^lab/.test(action) ? 'L' : !finAct ? 'F' : action === 'salesSet' || action === 'periodSet' || action === 'periodClear' ? 'X' : 'M'; }
function v1sDueAdd_(action, finAct) {
  const k = v1sKind_(action, finAct), d = v1sDueGet_() || { k: '', n: 0 };
  if (d.k.indexOf(k) < 0) d.k += k; d.t = Date.now(); d.n = 0; v1sDuePut_(d);
}
function v1sLate_(d) { return !!(d && d.k && d.n < 3 && Date.now() - d.t > 30000); }
// chưa đối chiếu cả 4 sổ hôm nay (thay lịch 23h30 khi chưa dán Code.gs vào Apps Script)
function v1sDaily_(who) { try { return FARM_ === 'QN1' && !!who && who.role !== 'viewer' && who.role !== 'entry' && v1sOn_() && PropertiesService.getScriptProperties().getProperty('v1sAll') !== todayVn_() && !v1sTried_(); } catch (e) { return false; } }
// lần đối chiếu hằng ngày lỗi (không mở được V1, thiếu tab…): chỉ thử lại 30 phút một lần, nhiều máy mở app cùng lúc cũng không chạy trùng
function v1sTried_() { try { return !!CacheService.getScriptCache().get('v1sTry' + SERVER_VERSION); } catch (e) { return false; } }   // theo bản máy chủ: bản mới thử lại ngay
function v1sTry_() { try { CacheService.getScriptCache().put('v1sTry' + SERVER_VERSION, '1', 1800); } catch (e) { /* bỏ qua */ } }
function v1sPush_() {
  if (!v1sDueGet_() && !v1sDaily_(WHO_ || { role: 'admin' })) return out_({ ok: true, n: 0 });
  if (!v1sClaim_()) return out_({ ok: true, n: 0, busy: 1 });   // lượt khác đang chép: nó sẽ chép luôn việc này trước khi kết thúc
  V1S_HELD_ = true;
  let n = 0, bad = '', rounds = 0, open = true;
  try {
    let d = v1sDueGet_(); if (!d && v1sDaily_({ role: 'admin' })) { v1sTry_(); d = { k: 'all', n: 0 }; }   // việc đối chiếu hằng ngày
    while (d && d.k) {
      bad = '';
      (d.k === 'all' ? ['all'] : d.k.split('')).forEach(function (k) { const r = v1sRunNow_(k); n += r.n; if (!r.ok) bad += k; });
      rounds++;
      const done = d, stop = rounds >= 4 || Date.now() - T0_ > 150000;
      // dưới khoá ghi: việc chờ không đổi từ lúc bắt đầu → xoá; có người vừa lưu thêm → chép tiếp vòng nữa. Bị ngắt giữa chừng thì việc chờ vẫn còn, máy khác chép lại.
      const next = v1sLocked_(20000, function () {
        const c = CacheService.getScriptCache(), cur = v1sDueGet_(), fresh = !!(cur && cur.k && !(cur.t === done.t && cur.k === done.k));
        if (bad && bad !== 'all') { let k = bad; if (fresh) cur.k.split('').forEach(function (x) { if (k.indexOf(x) < 0) k += x; }); v1sDuePut_({ k: k, t: Date.now(), n: (done.n || 0) + 1 }); }   // lỗi: thử lại tối đa 3 lần, sau đó chờ lần đối chiếu hằng ngày
        else if (!fresh) c.remove(V1S_DUE);
        else if (!stop) return cur;
        c.remove(V1S_BUSY); return { end: 1 };
      });
      if (next && next.end) { open = false; break; }
      d = next;   // null: không lấy được khoá → giữ việc chờ, lần sau chép lại (không trùng)
    }
    return out_({ ok: true, n: n, bad: bad || undefined, rounds: rounds });
  } finally { V1S_HELD_ = false; if (open) v1sFree_(); }
}
// Bộ hẹn giờ ~23h30 mỗi ngày (đối chiếu, chép bù cả phần sửa thẳng trong Sheet V2) – tên hàm không có "_" để Google gọi được
function chepSangV1Tick() { let m = null; try { m = ghMod_(); } catch (e) { m = null; } return (m && m.v1sRun_ ? m.v1sRun_ : v1sRun_)('all'); }
// BẬT: chọn hàm này → Chạy (một lần). Chép ngay mọi số liệu QN1 từ 22/12 rồi chép tự động sau mỗi lần lưu.
function batChepSangV1() {
  PropertiesService.getScriptProperties().setProperty('v1sync', 'on');
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'chepSangV1Tick') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('chepSangV1Tick').timeBased().atHour(23).nearMinute(30).everyDays(1).inTimezone('Asia/Ho_Chi_Minh').create();   // Liam: số liệu nhập 16h–23h → đối chiếu, chép bù mỗi ngày ~23h30
  const r = chepSangV1Tick();
  Logger.log('Đã bật chép sang V1. Lần chép đầu: ' + (r.ok ? 'xong, ' + r.n + ' ô/dòng' : 'LỖI') + (r.log.length ? ' – ' + r.log.join('; ') : ''));
}
function tatChepSangV1() {
  PropertiesService.getScriptProperties().setProperty('v1sync', 'off');
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'chepSangV1Tick') ScriptApp.deleteTrigger(t); });
  Logger.log('Đã tắt chép sang V1.');
}
