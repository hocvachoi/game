// CHẤM ĐỎ (V6.15) — nhắc việc trên các nút ở bản đồ. KHÔNG tốn đọc/ghi Firestore: chỉ dùng dữ liệu đang có ở máy.
//  - Nhiệm vụ (#map-quest): đỏ khi CHƯA nhận nhiệm vụ (và còn ải để làm) hoặc nhiệm vụ ĐÃ hoàn thành chờ nhận thưởng.
//  - Quay số (#open-wheel): đỏ khi còn lượt quay hôm nay (bộ đếm localStorage + assets/wheel/wheel.json, tải 1 lần).
//  - Ranked (#open-ranked) / PvP (#open-pvp): đỏ khi còn lượt đánh hôm nay. Số lượt lấy từ tài liệu đã đọc trong phiên (Ranked.doc / Pvp.doc);
//    chưa mở lần nào trong phiên thì dùng số lượt đã nhớ ở máy cho NGÀY HÔM NAY (localStorage), không có thì coi như còn lượt (ngày mới được reset 0 giờ VN).
//  Cập nhật: mỗi khi vẽ bản đồ (renderMapPlayerInfo) và 4 giây/lần (chỉ tính toán ở máy).
const Dots = {
  timer: null, wheelTried: false,
  vnDay() { const d = new Date(Date.now() + 7 * 3600 * 1000); return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(); },
  mark(id, on) {
    const b = document.getElementById(id); if (!b) return;
    let d = b.querySelector(':scope > .red-dot');
    if (!d) { d = document.createElement('i'); d.className = 'red-dot'; d.setAttribute('aria-hidden', 'true'); b.append(d); }
    d.hidden = !on;
  },
  remember(mode, left) { try { localStorage.setItem(`rpg.dot.${mode}.${Player.uid}`, JSON.stringify({ d: this.vnDay(), left })); } catch (e) { /* bỏ qua */ } },
  recall(mode) {
    try { const v = JSON.parse(localStorage.getItem(`rpg.dot.${mode}.${Player.uid}`)); return v && v.d === this.vnDay() ? Number(v.left) : null; } catch (e) { return null; }
  },
  // Số lượt còn lại; null = chưa biết (coi như còn lượt).
  leftOf(mode, mod) {
    if (mod.doc) { const n = mod.leftToday(); this.remember(mode, n); return n; }
    return this.recall(mode);
  },
  refresh() {
    if (typeof Player === 'undefined' || !Player.data || !Player.uid) return;
    if (!this.timer) this.timer = setInterval(() => this.refresh(), 4000);
    // Nhiệm vụ
    const q = Quest.active();
    this.mark('map-quest', q ? q.d >= q.x : Quest.stages().length > 0);
    // Quay số
    if (!Wheel.cfg && !this.wheelTried) { this.wheelTried = true; Wheel.load().then(() => this.refresh()).catch(() => { /* không có vòng quay: không hiện chấm */ }); }
    this.mark('open-wheel', Boolean(Wheel.cfg) && Wheel.left() > 0);
    // Ranked (cần có lớp) và PvP
    const rl = Player.data.room ? this.leftOf('ranked', Ranked) : 0;
    this.mark('open-ranked', Boolean(Player.data.room) && (rl === null || rl > 0));
    const pl = this.leftOf('pvp', Pvp);
    this.mark('open-pvp', pl === null || pl > 0);
  },
  clear() { if (this.timer) { clearInterval(this.timer); this.timer = null; } this.wheelTried = false; ['map-quest', 'open-wheel', 'open-ranked', 'open-pvp'].forEach(id => this.mark(id, false)); }
};
