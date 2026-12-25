// BOSS RAID TỰ ĐỘNG (18h–22h giờ VN) + THƯỞNG TỰ ĐỘNG cho mọi Boss — bổ sung cho Raid (games/boss-battle.js).
// Boss giáo viên mở ở trang admin được ưu tiên; cũng trả thưởng tự động, giáo viên chốt thưởng là phần THÊM.
// Dữ liệu: raidauto/<khối> = { Id (yyyymmddHHMM giờ VN), At } trỏ tới Boss tự động mới nhất: raids/<khối>_<Id>_2 (cùng cấu trúc Boss thủ công).
// Người đầu tiên bấm vào (khi Boss trước đã kết thúc ≥ COOLDOWN_MIN phút) tạo Boss mới. Thưởng tự động: mỗi học sinh tự nhận sau khi bảng đã CHỐT
// (Rules không nhận thêm sát thương), đánh dấu P.<UID>.c = true + hồ sơ LastRaid trong cùng transaction nên chỉ nhận một lần.
Object.assign(Raid, {
  A() { return CONFIG.RAID.AUTO; },
  vn(ms) { return new Date((ms === undefined ? Date.now() : ms) + 7 * 3600000); },   // đọc bằng getUTC*
  vnDay() { return this.vn().toISOString().slice(0, 10); },
  vnStamp() { return this.vn().toISOString().slice(0, 16).replace(/\D/g, ''); },
  raidDoc(grade, sid, slot) { return FirebaseService.db.collection('raids').doc(`${grade}_${sid}_${slot}`); },
  pointerDoc(grade) { return FirebaseService.db.collection('raidauto').doc(String(grade)); },
  bossOver(b) {
    const start = this.tsMs(b.StartAt);
    return Boolean(b.DefeatedAt) || Number(b.Damage) >= Number(b.MaxHP) || Boolean(start && Date.now() >= start + this.R().BOSS_MIN * 60000);
  },
  cooldownText() { return `Boss đã kết thúc. Boss mới sẽ xuất hiện sau ${this.A().COOLDOWN_MIN} phút.`; },

  // ----- giới hạn số Boss tự động mỗi ngày (chỉ ở trình duyệt này) -----
  countKey() { return `rpg.raidboss.${Player.uid}.${this.vnDay()}`; },
  joinedToday() { try { const a = JSON.parse(localStorage.getItem(this.countKey()) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } },
  countBoss(id) {
    const list = this.joinedToday();
    if (!list.includes(id)) { try { localStorage.setItem(this.countKey(), JSON.stringify(list.concat(id))); } catch (e) { /* bỏ qua */ } }
  },

  // ----- chọn trận khi bấm Boss Raid: trả { sid, slot, create?, prevId? } hoặc null (đã báo lý do) -----
  async target(grade) {
    await this.loadOpen();
    const S = this.sess;
    let manualDone = false;
    if (S && S.Open === true && /^\d{12}$/.test(String(S.Id)) && String(S.Grade) === grade) {
      const snap = await this.raidDoc(grade, S.Id, 1).get();
      if (!snap.exists || !this.bossOver(snap.data())) return { sid: String(S.Id), slot: 1 };
      manualDone = true;
    }
    const A = this.A(), hour = this.vn().getUTCHours(), inWindow = hour >= A.FROM_HOUR && hour < A.TO_HOUR;
    const closed = `${manualDone ? 'Đợt Boss Raid giáo viên mở đã kết thúc. ' : ''}Boss Raid tự động mở từ ${A.FROM_HOUR}h đến ${A.TO_HOUR}h hằng ngày.`;
    if (!A.ENABLED || hour < A.FROM_HOUR || hour > A.TO_HOUR) { setMsg(closed, true); return null; }   // giờ TO_HOUR: còn cho vào Boss tạo sát giờ đóng
    const pointer = await this.pointerDoc(grade).get(), prevId = pointer.exists ? String(pointer.data().Id) : '';
    if (prevId) {
      const ref = this.raidDoc(grade, prevId, 2), snap = await ref.get();
      if (snap.exists) {
        const b = snap.data(), id = ref.id;
        if (!this.bossOver(b)) {
          if (!(b.P || {})[Player.uid] && !this.joinedToday().includes(id) && this.joinedToday().length >= A.DAILY_LIMIT) { setMsg(this.limitText(), true); return null; }
          return { sid: prevId, slot: 2 };
        }
        const mine = (b.P || {})[Player.uid];
        if (mine && !mine.c) { this.addPending(id); this.scheduleSettle(1000); }
        // Boss đã hết máu nhưng máy hạ chưa kịp ghi DefeatedAt → ghi hộ (Rules tự kiểm tra)
        if (!b.DefeatedAt && Number(b.Damage) >= Number(b.MaxHP)) { try { await ref.update({ DefeatedAt: firebase.firestore.FieldValue.serverTimestamp() }); } catch (e) { /* bỏ qua */ } }
        const end = this.tsMs(b.DefeatedAt) || (this.tsMs(b.StartAt) + this.R().BOSS_MIN * 60000);
        if (Date.now() < end + A.COOLDOWN_MIN * 60000) { setMsg(this.cooldownText(), false); return null; }
      }
    }
    if (!inWindow) { setMsg(closed, true); return null; }
    if (this.joinedToday().length >= A.DAILY_LIMIT) { setMsg(this.limitText(), true); return null; }
    return { sid: this.vnStamp(), slot: 2, create: true, prevId };
  },
  limitText() { return `Hôm nay bạn đã đánh đủ ${this.A().DAILY_LIMIT} Boss. Hẹn gặp lại ngày mai!`; },

  // ----- danh sách Boss còn chờ nhận thưởng (nhớ ở trình duyệt) -----
  pendingKey() { return 'rpg.raidpending.' + Player.uid; },
  pendingList() { try { const a = JSON.parse(localStorage.getItem(this.pendingKey()) || '[]'); return Array.isArray(a) ? a.filter(x => /^[6-9]_\d{12}_[12]$/.test(x)) : []; } catch (e) { return []; } },
  savePending(list) { try { localStorage.setItem(this.pendingKey(), JSON.stringify(list.slice(-6))); } catch (e) { /* bỏ qua */ } },
  addPending(id) { const list = this.pendingList(); if (!list.includes(id)) this.savePending(list.concat(id)); },
  dropPending(id) { this.savePending(this.pendingList().filter(x => x !== id)); },

  // Thời điểm (ms) bảng xếp hạng đã chốt. Boss bị hạ: DefeatedAt + SETTLE_SEC; hết giờ: StartAt + BOSS_MIN + SETTLE_SEC.
  settleAt(b) {
    const defeated = this.tsMs(b.DefeatedAt);
    return defeated ? defeated + this.A().SETTLE_SEC * 1000 : this.tsMs(b.StartAt) + this.R().BOSS_MIN * 60000 + this.A().SETTLE_SEC * 1000;
  },
  rankOf(P, uid) {
    const mine = Number(P[uid] && P[uid].d) || 0;
    return mine > 0 ? 1 + Object.values(P).filter(v => Number(v && v.d) > mine).length : 0;   // cùng sát thương = cùng hạng
  },
  rewardOf(rank, beaten) {
    const tier = rank > 0 && this.A().REWARDS.find(t => rank <= t.upTo);
    if (!tier) return null;
    const rate = beaten ? 1 : this.A().FAIL_RATE;
    return { gold: Math.floor(tier.gold * rate), crystals: Math.floor(tier.crystals * rate) };
  },
  scheduleSettle(ms) {
    clearTimeout(this.settleTimer);
    this.settleTimer = setTimeout(() => this.settlePending(), Math.max(1000, ms));
  },
  // Nhận thưởng mọi Boss đã chốt. Chưa chốt → hẹn giờ thử lại (mỗi lần 1 lượt đọc cho mỗi Boss đang chờ).
  async settlePending() {
    if (this.settling || !Player.data || !FirebaseService.configured) return;
    this.settling = true;
    let wait = 0;
    try {
      for (const id of this.pendingList()) {
        try {
          const ref = FirebaseService.db.collection('raids').doc(id), snap = await ref.get(), b = snap.exists ? snap.data() : null;
          const mine = b && (b.P || {})[Player.uid];
          if (!mine || mine.c || id.split('_')[0] !== String(Player.u.cls)) { this.dropPending(id); continue; }
          const left = this.settleAt(b) - Date.now();
          if (left > 0) { wait = wait ? Math.min(wait, left + 500) : left + 500; continue; }
          const got = await this.claimReward(ref);
          this.dropPending(id);
          if (got) this.toast(`Boss Raid: bạn đạt hạng ${got.rank}. Đã nhận +${this.fmt(got.gold)} Vàng, +${got.crystals} Đá quý!`);
        } catch (e) {
          console.warn('Raid reward failed:', id, e);
          if (e.code !== 'permission-denied' && e.code !== 'day-cap') wait = wait || 30000;   // lỗi mạng: thử lại; bị từ chối (vd lệch giờ máy): giữ lại, thử ở lần đăng nhập/bấm Raid sau
        }
      }
    } finally { this.settling = false; if (wait) this.scheduleSettle(wait); }
  },
  // 1 transaction: đọc hồ sơ + Boss; cộng Vàng/Crystal, ghi LastRaid và đánh dấu c. Trả null nếu không có thưởng.
  async claimReward(ref) {
    const uid = Player.uid, pref = FirebaseService.getStudentRef(Player.u.cls, Player.u.name);
    const out = await FirebaseService.db.runTransaction(async t => {
      const [ps, rs] = await Promise.all([t.get(pref), t.get(ref)]);
      if (!ps.exists || !rs.exists) return null;
      const cur = ps.data(), b = rs.data(), P = b.P || {};
      if (cur.UID !== uid || !P[uid] || P[uid].c) return null;
      const rank = this.rankOf(P, uid), reward = this.rewardOf(rank, Number(b.Damage) >= Number(b.MaxHP));
      if (!reward || (!reward.gold && !reward.crystals)) return null;
      const fields = { Golds: (cur.Golds || 0) + reward.gold, Crystals: (cur.Crystals || 0) + reward.crystals, LastRaid: ref.id };
      const probe = Player.withDay(cur, { ...fields });
      if (probe.capped) throw Object.assign(new Error('Đã đạt giới hạn thưởng trong ngày'), { code: 'day-cap' });   // giữ lại, thử ngày mai
      Player.withDay(cur, fields);
      t.update(pref, fields);
      t.update(ref, { [`P.${uid}.c`]: true });
      return { rank, ...reward, next: { ...cur, ...fields } };
    });
    if (out && Player.uid === uid) { Player.apply(out.next); renderMapPlayerInfo(); }
    return out;
  },
  toast(text) {
    const n = el('div', 'raid-toast', text), close = el('button', 'btn ghost', 'Đóng');
    close.type = 'button'; close.onclick = () => n.remove(); n.setAttribute('role', 'status');
    n.append(close); document.body.append(n);
    setTimeout(() => n.remove(), 15000);
  }
});
