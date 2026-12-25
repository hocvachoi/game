// V6.1: PvP — đấu 1–1 trực tuyến giữa hai học sinh CÙNG KHỐI. KHÔNG thay thế Ranked (Ranked = đấu với bản chụp offline, điểm `Pt`; PvP = người thật, điểm riêng `Star_PvP`).
//
// LUẬT (CONFIG.PVP trong js/config.js; mục [RULES] phải khớp firestore.rules → khối `match /pvp/...` và `match /pvprank/...`):
//  - Câu hỏi = Dungeon_1 + Dungeon_2 của khối (như Boss Raid: Raid.loadRaidQuestions). Mỗi hiệp đảo lại bộ câu hỏi; hai người KHÔNG cần cùng câu.
//  - Trận 3 hiệp, mỗi hiệp tối đa 2 phút, HP đầy lại ở đầu mỗi hiệp. Hiệp kết thúc khi một người về 0 HP hoặc hết 2 phút.
//      · Trả lời ĐÚNG → gây sát thương lên đối thủ (công thức chung Effects.attack, tính bằng chỉ số bản chụp của đối thủ).
//      · Trả lời SAI → bị đối thủ tấn công ngay (ATK của đối thủ), KHÔNG có đồng hồ đếm giờ trả lời.
//      · Cả hai cùng về 0 HP (do trễ đồng bộ) → ai gây NHIỀU sát thương hơn thắng hiệp. Hết 2 phút: %HP cao hơn thắng; bằng nhau thì xét sát thương; bằng nữa = hòa hiệp.
//      · Thắng 2 hiệp đầu thì bỏ hiệp 3. Tổng kết bằng nhau (hòa) = CẢ HAI được tính là thắng.
//  - Ghép trận: không truy vấn danh sách. Mỗi khối có MỘT tài liệu phòng chờ pvp/lobby_<khối>. Bấm "Tìm trận": transaction đọc phòng chờ →
//      có phòng còn hạn của người khác → vào phòng (tạo pvp/m_<khối>_<R> và xóa phòng chờ trong CÙNG transaction); chưa có → tự tạo phòng chờ.
//      Người tạo phòng đợi LOBBY_LOCK_SEC (30) giây (không hủy được), sau đó mới hủy được; phòng hết hạn tự nhiên (không tốn ghi để dọn: người sau ghi đè phòng cũ).
//  - Giới hạn DAILY_MATCHES (3) trận/ngày, tính lúc trận BẮT ĐẦU (hai người đã vào phòng). Bỏ trận = thua (−1 sao, không có Vàng).
//  - Thưởng: Thắng +2 sao, floor(100 × (1 + sao/10)) Vàng, floor(1 × (1 + sao/20)) Crystal. Thua −1 sao (tối thiểu 5), floor(20 × (1 + sao/10)) Vàng. `sao` = sao của mình TRƯỚC trận.
//
// ĐỒNG BỘ: mỗi người chỉ ghi trường của CHÍNH MÌNH (a hoặc b) trong tài liệu trận:
//    { D1..D3 sát thương đã gây cộng dồn từng hiệp (DMG gây ra), S1..S3 HP tự mất ròng từng hiệp (DMG nhận: trả lời sai − hồi máu, có thể ÂM), K1..K3 báo hạ từng hiệp (0 | 1 = mình bị hạ | 2 = mình tung đòn hạ đối thủ), Q số câu đã trả lời,
//      Rn hiệp đã bắt đầu gần nhất (1..3), Z 1 = đã đánh xong phần của mình, X (0 | 1 bỏ trận | 2 báo đối thủ bỏ), T giờ máy chủ }.
//  - V6.11: mỗi chu kỳ FLUSH_SEC (3) giây → 1 GHI (có thay đổi) hoặc NHỊP TIM (không thay đổi; chỉ đổi T) cho tới khi mình đánh xong (Z = 1). Nhận dữ liệu đối thủ bằng onSnapshot: họ ghi 1 lần = mình đọc 1 lần (không ghi thì không đọc). Có người bị hạ → ghi NGAY (K), máy kia phát hoạt ảnh đòn kết liễu.
//  - Sát thương đối thủ gửi tới được TRỪ THẲNG vào HP (không qua hiệu ứng nào của mình hay của đối thủ). HP mình = HP tối đa − D(đối thủ) − S(mình) khớp chính xác ở cả hai máy.
//  - HP mình = HP tối đa − D(đối thủ) − S(mình); HP đối thủ = HP tối đa − D(mình) − S(đối thủ). D của đối thủ tăng → phát hoạt ảnh đối thủ tấn công rồi trừ HP.
//  - Đối thủ không ghi quá IDLE_SEC + IDLE_GRACE_SEC giây (10 giây ≈ 3 nhịp; 30 giây đầu trận được miễn vì máy họ còn đang tải) mà chưa xong → báo X = 2 (Rules kiểm tra bằng giờ máy chủ) và thắng cả trận.
//  - Kết quả cuối tính từ DỮ LIỆU ĐÃ LƯU của hai bên; chỉ chốt khi dữ liệu hiệp liên quan của đối thủ đã cuối cùng (Rn/Z) hoặc chờ quá SETTLE_WAIT_SEC.
//
// ĐỌC/GHI mỗi học sinh/trận: mở hộp thoại 1 đọc (cache 5 phút) · vào/tạo phòng 1 đọc + 1–2 ghi (+2–3 đọc của Rules khi VÀO phòng) · người tạo phòng 1 đọc khi có người vào (onSnapshot)
//    · bắt đầu trận 1 đọc + 1 ghi · mỗi chu kỳ 15s: 1 đọc + (0 hoặc 1) ghi · ghi kết quả 2 đọc + 2 ghi. Trận dài tối đa ~26 chu kỳ.
// Chống gian lận mức cơ bản (Plan 10.4): Rules giới hạn 3 trận/ngày, khoảng cách ghi ≥ 12 giây, sát thương mỗi lần gửi, chỉ ghi phần của mình, giờ báo kết quả, sao +2/−1.
// KHÔNG kiểm tra được trả lời đúng thật hay không (trình duyệt tự báo).
const Pvp = {
  doc: null, at: 0, busy: false, wait: null, m: null, questions: null, world: null,
  C() { return CONFIG.PVP; },
  grade() { return String(Player.u.cls); },
  rankRef() { return FirebaseService.db.collection('pvprank').doc(this.grade()); },
  lobbyRef() { return FirebaseService.db.collection('pvp').doc('lobby_' + this.grade()); },
  matchRef(R) { return FirebaseService.db.collection('pvp').doc(`m_${this.grade()}_${R}`); },
  vnDay(ms = Date.now()) { const d = new Date(ms + 7 * 3600 * 1000); return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(); },
  fmt(n) { return Math.round(n).toLocaleString('vi-VN'); },
  sleep(ms) { return new Promise(r => setTimeout(r, ms)); },
  tsMs(v) { return v && typeof v.toMillis === 'function' ? v.toMillis() : 0; },
  rid() { const c = 'abcdefghijklmnopqrstuvwxyz0123456789'; let s = ''; for (let i = 0; i < 16; i++) s += c[Math.floor(Math.random() * c.length)]; return s; },
  mmss(sec) { sec = Math.max(0, Math.floor(sec)); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; },

  // ----- hồ sơ PvP: pvprank/<khối> = { <UID>: { N, Star_PvP, D, Cnt, Rs, Wn, LS, LE } } -----
  // N tên · Star_PvP số sao · D ngày VN · Cnt số trận đã BẮT ĐẦU hôm nay · Rs số trận đã GHI KẾT QUẢ hôm nay · Wn số trận thắng hôm nay · LS giờ bắt đầu trận gần nhất · LE giờ ghi kết quả gần nhất.
  // Một tài liệu cho cả khối: sau này làm bảng xếp hạng PvP chỉ cần 1 lượt đọc (không cần truy vấn).
  entry() { return (this.doc && this.doc[Player.uid]) || null; },
  star() { const e = this.entry(); return e && Number.isFinite(Number(e.Star_PvP)) ? Number(e.Star_PvP) : this.C().START_STAR; },
  usedToday(e = this.entry()) { return e && e.D === this.vnDay() ? Number(e.Cnt) || 0 : 0; },
  leftToday() { return Math.max(0, this.C().DAILY_MATCHES - this.usedToday()); },
  unreported(e = this.entry()) { return Boolean(e && e.D === this.vnDay() && (Number(e.Cnt) || 0) > (Number(e.Rs) || 0)); },
  async load(force) {
    if (!force && this.doc && Date.now() - this.at < this.C().CACHE_SEC * 1000) return this.doc;
    const snap = await this.rankRef().get();
    this.doc = snap.exists ? snap.data() : {}; this.at = Date.now();
    return this.doc;
  },

  // ----- hộp thoại PvP -----
  setStatus(text, isError = false) { const s = $('#pvp-status'); s.textContent = text; s.classList.toggle('is-error', Boolean(isError)); },
  async open() {
    if (this.busy || this.m || this.wait) return;
    if (!FirebaseService.configured) { setMsg(FirebaseService.errorMessage, true); return; }
    const dialog = $('#pvp-dialog');
    dialog.hidden = false; this.setStatus('Đang tải…');
    $('#pvp-close').onclick = () => { dialog.hidden = true; };
    $('#pvp-find').onclick = () => this.find();
    $('#pvp-cancel').onclick = () => this.cancelWait();
    $('#pvp-cancel').hidden = true; $('#pvp-find').hidden = false; $('#pvp-find').disabled = true; $('#pvp-close').disabled = false;
    $('#pvp-grade').textContent = this.grade();
    this.busy = true;
    try {
      await this.load(false);
      await this.settleOrphan();
      this.render();
    } catch (e) {
      console.error('PvP open failed:', e);
      this.setStatus(e.code === 'permission-denied' ? 'Không vào được PvP (cần đăng firestore.rules mới nhất).' : 'Không tải được PvP: ' + (e.message || 'lỗi không rõ'), true);
    } finally { this.busy = false; }
  },
  render() {
    const C = this.C(), left = this.leftToday(), e = this.entry();
    $('#pvp-me').textContent = `★ Sao: ${this.star()} · Trận hôm nay: ${C.DAILY_MATCHES - left}/${C.DAILY_MATCHES}` + (e && e.D === this.vnDay() ? ` · Thắng hôm nay: ${Number(e.Wn) || 0}` : '');
    const blocked = this.unreported();
    $('#pvp-find').disabled = left <= 0 || blocked;
    this.setStatus(left <= 0 ? 'Hôm nay bạn đã đủ số trận PvP. Hẹn bạn ngày mai!'
      : blocked ? 'Trận trước chưa được ghi kết quả. Thử lại sau vài phút.'
        : `Đấu 1–1 với một bạn cùng khối ${this.grade()} đang online: ${C.ROUNDS} hiệp, mỗi hiệp ${C.ROUND_SEC / 60} phút. Thắng +${C.WIN_STAR} sao, thua −${C.LOSE_STAR} sao (tối thiểu ${C.MIN_STAR}).`);
  },
  // Trận cũ bị bỏ dở (tắt tab/mất mạng) mà chưa ghi kết quả: sau ORPHAN_MIN phút tính THUA (−1 sao, không thưởng) để không né trừ sao bằng cách tắt trình duyệt.
  async settleOrphan() {
    const e = this.entry();
    if (!this.unreported(e)) return;
    if (Date.now() - this.tsMs(e.LS) < this.C().ORPHAN_MIN * 60000) return;
    await this.report(-1, 'orphan');
  },

  // ----- tìm trận -----
  async find() {
    if (this.busy || this.m || this.wait) return;
    this.busy = true; $('#pvp-find').disabled = true; $('#pvp-close').disabled = true;
    this.setStatus('Đang tìm phòng…');
    try {
      const world = WorldMap.world;
      if (!world) throw new Error('Chưa tải được bản đồ của khối.');
      const questions = await Raid.loadRaidQuestions(world);
      if (!questions.length) throw new Error('Chưa có câu hỏi trong hầm ngục của khối này.');
      this.world = world; this.questions = questions;
      if (this.leftToday() <= 0) throw new Error('Hôm nay bạn đã đủ số trận PvP.');
      const got = await this.lobbyTxRetry();
      if (got.role === 'b') await this.beginMatch(got.R, 'b', got.opp);
      else this.hostWait(got.R);
    } catch (e) {
      console.error('PvP find failed:', e);
      this.setStatus(e.code === 'permission-denied' ? 'Máy chủ từ chối ghép trận (rules chưa cập nhật hoặc thao tác quá nhanh).' : (e.message || 'Không ghép được trận.'), true);
      $('#pvp-close').disabled = false; $('#pvp-find').disabled = false;
    } finally { this.busy = false; }
  },
  // V7: nhiều người cùng bấm "Tìm trận" một lúc (điển hình: hai bên cùng bấm ngay sau trận 1) → Rules kiểm tra phòng chờ tại thời điểm GHI nên từ chối lần ghi đến sau
  // (permission-denied) thay vì để transaction tự thử lại. Gặp lỗi này thì đọc lại phòng chờ rồi thử lại vài lần (chờ ngẫu nhiên để hai bên không đụng nhau nữa).
  async lobbyTxRetry() {
    let last;
    for (let i = 0; i < 6; i++) {
      try { return await this.lobbyTx(); } catch (e) {
        last = e;
        if (e.code !== 'permission-denied') throw e;
        console.warn('PvP: phòng chờ vừa bị người khác thay đổi, thử lại lần ' + (i + 1));
        this.setStatus('Đang ghép trận…');
        await this.sleep(300 + Math.random() * 700 + i * 250);
      }
    }
    throw last;
  },
  // 1 transaction trên phòng chờ của khối: có phòng còn hạn của người khác → vào (tạo tài liệu trận + xóa phòng chờ cùng lúc); không thì tự tạo phòng chờ.
  lobbyTx() {
    const uid = Player.uid, me = Player.snapshot(), C = this.C(), lref = this.lobbyRef(), FV = firebase.firestore.FieldValue;
    return FirebaseService.db.runTransaction(async t => {
      const snap = await t.get(lref), d = snap.exists ? snap.data() : null;
      const age = d && d.T && d.T.toMillis ? Date.now() - d.T.toMillis() : Infinity;
      if (d && d.R && d.U && d.U !== uid && age < C.LOBBY_JOIN_MAX_SEC * 1000) {
        const opp = { N: d.N, Lv: d.Lv, Ch: d.Ch, Eq: d.Eq || {} };
        const zero = () => ({ D1: 0, D2: 0, D3: 0, S1: 0, S2: 0, S3: 0, K1: 0, K2: 0, K3: 0, Q: 0, Rn: 1, Z: 0, X: 0, T: FV.serverTimestamp() });
        t.set(this.matchRef(d.R), { R: d.R, A: d.U, B: uid, SA: opp, SB: me, C: FV.serverTimestamp(), a: zero(), b: zero() });
        t.set(lref, { R: '', U: '', T: FV.serverTimestamp() });
        return { role: 'b', R: d.R, opp };
      }
      const R = this.rid();
      t.set(lref, { R, U: uid, N: me.N, Lv: me.Lv, Ch: me.Ch, Eq: me.Eq, T: FV.serverTimestamp() });
      return { role: 'a', R };
    });
  },
  // Người tạo phòng nghe tài liệu trận bằng onSnapshot (chỉ tốn đọc khi người kia vào), KHÔNG thăm dò lặp lại.
  hostWait(R) {
    const C = this.C(), w = this.wait = { R, t0: Date.now(), unsub: null, timer: null };
    $('#pvp-find').hidden = true; $('#pvp-cancel').hidden = false; $('#pvp-cancel').disabled = true;
    w.unsub = this.matchRef(R).onSnapshot(snap => {
      if (this.wait !== w || !snap.exists) return;
      const d = snap.data();
      this.stopWait();
      this.beginMatch(R, 'a', d.SB).catch(e => { console.error('PvP begin failed:', e); this.setStatus(e.message || 'Không bắt đầu được trận.', true); });
    }, err => { console.warn('PvP lobby listener failed:', err); });
    const tick = () => {
      if (this.wait !== w) return;
      const sec = (Date.now() - w.t0) / 1000;
      if (sec >= C.LOBBY_EXPIRE_SEC) { this.stopWait(); this.render0(); this.setStatus('Chưa có bạn nào cùng khối đang tìm trận. Thử lại sau nhé!'); return; }
      if (sec < C.LOBBY_LOCK_SEC) this.setStatus(`Đang chờ đối thủ cùng khối… (${Math.ceil(C.LOBBY_LOCK_SEC - sec)}s)`);
      else { $('#pvp-cancel').disabled = false; this.setStatus('Vẫn chưa có đối thủ. Bạn có thể chờ thêm hoặc hủy.'); }
    };
    w.timer = setInterval(tick, 1000); tick();
  },
  render0() { $('#pvp-cancel').hidden = true; $('#pvp-find').hidden = false; $('#pvp-close').disabled = false; this.render(); },
  stopWait() { const w = this.wait; if (!w) return; clearInterval(w.timer); if (w.unsub) w.unsub(); this.wait = null; },
  async cancelWait() {
    const w = this.wait; if (!w) return;
    $('#pvp-cancel').disabled = true;
    try {
      const FV = firebase.firestore.FieldValue, lref = this.lobbyRef();
      const res = await FirebaseService.db.runTransaction(async t => {
        const s = await t.get(lref), d = s.exists ? s.data() : null;
        if (d && d.R === w.R && d.U === Player.uid) { t.set(lref, { R: '', U: '', T: FV.serverTimestamp() }); return 'cleared'; }
        return 'taken';
      });
      if (res === 'cleared' && this.wait === w) { this.stopWait(); this.render0(); this.setStatus('Đã hủy tìm trận.'); }
      // 'taken': đã có người vào trước khi hủy → tiếp tục chờ, onSnapshot sẽ báo trận.
    } catch (e) {
      console.warn('PvP cancel failed:', e);
      $('#pvp-cancel').disabled = false;
    }
  },

  // ----- bắt đầu trận: đếm trận trong ngày (1 transaction trên tài liệu xếp hạng PvP của khối) -----
  async startOp() {
    const C = this.C(), uid = Player.uid, ref = this.rankRef(), FV = firebase.firestore.FieldValue, today = this.vnDay();
    await FirebaseService.db.runTransaction(async t => {
      const snap = await t.get(ref), data = snap.exists ? snap.data() : {}, o = data[uid];
      let next;
      if (!o) next = { N: Player.data.nick, Star_PvP: C.START_STAR, D: today, Cnt: 1, Rs: 0, Wn: 0, LS: FV.serverTimestamp() };
      else {
        const same = o.D === today, cnt = same ? Number(o.Cnt) || 0 : 0;
        if (cnt >= C.DAILY_MATCHES) throw new Error('Hôm nay bạn đã đủ số trận PvP.');
        if (same && (Number(o.Rs) || 0) < (Number(o.Cnt) || 0)) throw new Error('Trận trước chưa được ghi kết quả.');
        next = { N: Player.data.nick, Star_PvP: Number(o.Star_PvP) || C.START_STAR, D: today, Cnt: cnt + 1, Rs: same ? Number(o.Rs) || 0 : 0, Wn: same ? Number(o.Wn) || 0 : 0, LS: FV.serverTimestamp() };
        if (o.LE) next.LE = o.LE;
      }
      if (snap.exists) t.update(ref, { [uid]: next }); else t.set(ref, { [uid]: next });
      this.doc = { ...data, [uid]: { ...next, LS: { toMillis: () => Date.now() } } };
    });
    this.at = Date.now();
  },
  async beginMatch(R, side, oppSnap) {
    try { await this.startOp(); } catch (e) {
      console.error('PvP start failed:', e);
      this.setStatus('Không bắt đầu được trận: ' + (e.code === 'permission-denied' ? 'máy chủ từ chối (đủ trận hoặc rules chưa cập nhật).' : (e.message || 'lỗi không rõ')), true);
      this.render0(); return;
    }
    const opp = { N: String(oppSnap.N || 'Đối thủ'), Lv: Number(oppSnap.Lv) || 1, Ch: oppSnap.Ch, Eq: oppSnap.Eq || {} };
    const mon = Ranked.monsterFrom(opp), myStats = Player.stats();
    const zero = { D: [0, 0, 0], S: [0, 0, 0], K: [0, 0, 0], Q: 0, Rn: 1, Z: 0, X: 0 };
    this.m = {
      R, side, opp: side === 'a' ? 'b' : 'a', ref: this.matchRef(R), oppInfo: opp, mon,
      maxMe: Math.max(1, myStats.HP), maxOpp: Math.max(1, Number(mon.stats.HP) || 1),
      round: 1, rn: 1, z: false, phase: 'fight', results: [], rounds: 0, D: [0, 0, 0], S: [0, 0, 0], applied: [0, 0, 0], pendingHit: 0, q: 0,
      seen: { ...zero, T: Date.now() }, sent: { ...zero }, sentKey: '', dirty: false,
      lastWriteMs: Date.now(), lastTryMs: Date.now(), flushing: false, needAgain: false, live: false, unsub: null, offsetPending: false, finishing: false, K: [0, 0, 0], offset: 0, claim: false, claimBlockUntil: 0, quit: false,
      startedAt: Date.now(), roundStart: 0, tick: null, ending: false, ended: false, chain: Promise.resolve(), settleFrom: 0
    };
    this.m.sentKey = this.keyOf(this.m.sent);
    this.startBattle();
  },
  keyOf(v) { return JSON.stringify([v.D, v.S, v.K, v.Q, v.Rn, v.Z, v.X]); },

  // ----- chiến đấu (dùng lại Adventure/Stage/Quiz như Ranked) -----
  startBattle() {
    const A = Adventure, m = this.m, mon = m.mon;
    $('#pvp-dialog').hidden = true;
    A.teardown(); A.raid = null; A.world = this.world; A.monster = mon; A.monsterPool = [mon]; A.monsterStats = null; A.madness = false;
    A.level = { kind: 'pvp', index: 0, key: '', background: this.world.stages[0].background };
    $('#hud-nick').textContent = Player.data.nick; Player.renderHud();
    A.active = true; A.guard.bind(); A.guard.reset();
    show('screen-game');
    Stage.init({ background: A.level.background, monster: mon, character: CONFIG.selectedCharacter });
    Stage.reset();
    $('#screen-game').classList.add('is-pvp');
    $('#raid-top').hidden = true; $('#raid-top-btn').style.display = 'none'; $('#raid-bar').hidden = false;
    clearInterval(m.tick); m.tick = setInterval(() => this.onTick(), 1000);
    this.listen();
    this.startRound(1);
  },
  startRound(r) {
    const A = Adventure, m = this.m, box = $('#quiz');
    if (!m || m.ended) return;
    m.round = r; m.rn = Math.max(m.rn, r); m.z = false; m.rounds = Math.max(m.rounds, r); m.phase = 'fight'; m.ending = false; m.roundStart = Date.now(); m.pendingHit = 0; m.finishing = false;
    A.active = true; A.stopTimer();
    if (r > 1) Stage.reset();
    A.beginCombat();   // HP đầy cho cả hai bên (HP đối thủ theo bản chụp)
    A.combat.damageDealt = 0;
    A.quizCtl = Quiz.run(Quiz.pick(this.questions, this.questions.length), box, {
      loop: true,   // không có đồng hồ trả lời: không truyền begin
      result: (ok, sofar, total) => this.resolve(ok, sofar, total),
      finish: res => this.afterRound(res, box)
    });
    this.updateBar();
    this.applySeen();   // đối thủ có thể đã gây sát thương cho hiệp này trước khi mình tới
  },
  updateBar() {
    const m = this.m, C = this.C(); if (!m) return;
    const f = Adventure.combat, left = m.phase === 'fight' ? C.ROUND_SEC - (Date.now() - m.roundStart) / 1000 : 0;
    let w = 0, l = 0; m.results.forEach(x => { if (x > 0) w++; else if (x < 0) l++; });
    $('#raid-time').textContent = m.phase === 'fight' ? `PvP · Hiệp ${m.round}/${C.ROUNDS} · ${this.mmss(left)}` : `PvP · ${m.phase === 'settling' ? 'đang chốt kết quả' : 'nghỉ giữa hiệp'}`;
    $('#raid-counter').textContent = `Tỉ số ${w}–${l}`;
    $('#raid-mine').textContent = `Sát thương: ${this.fmt(f ? f.damageDealt : 0)}`;
  },
  onTick() {
    const m = this.m, C = this.C(); if (!m || m.ended) return;
    if (m.phase === 'fight') {
      this.updateBar();
      if (!m.ending && Date.now() - m.roundStart >= C.ROUND_SEC * 1000) this.endRound('time');
    }
    if (!m.flushing) this.afterRead();   // chỉ xử lý dữ liệu đã nhận (không tốn đọc): đối thủ im lặng, hết thời gian chờ chốt
    if (this.m !== m || m.ended || m.flushing) return;
    const now = Date.now(), gapOk = now - m.lastWriteMs >= (C.MIN_FLUSH_GAP_SEC + 1) * 1000;
    const urgent = gapOk && ((m.claim && m.sent.X !== 2) || (m.phase === 'settling' && m.dirty));
    if (now - m.lastTryMs >= C.FLUSH_SEC * 1000 || urgent) this.flush();
  },
  // Chụp giá trị hiệp hiện tại vào mảng (D: sát thương đã gây; S: HP tự mất ròng = HP đã mất − phần do đối thủ gây).
  captureCurrent() {
    const m = this.m, f = Adventure.combat; if (!m || !f || m.phase !== 'fight') return;
    const r = m.round - 1;
    m.D[r] = Math.max(m.D[r], Math.round(f.damageDealt));
    m.S[r] = Math.round((m.maxMe - f.playerHp) - (m.applied[r] - m.pendingHit));
  },
  vals() { const m = this.m; return { D: m.D.slice(), S: m.S.slice(), K: m.K.slice(), Q: m.q, Rn: m.rn, Z: m.z ? 1 : 0, X: m.quit ? 1 : (m.claim ? 2 : 0) }; },
  // Trần sát thương mỗi lần gửi (Rules): phần dư gửi ở chu kỳ sau (giá trị CỘNG DỒN nên không mất).
  capped(want) {
    const m = this.m; let allowed = this.C().MAX_FLUSH_DAMAGE;
    const D = want.D.map((v, k) => { const take = Math.min(Math.max(0, v - m.sent.D[k]), allowed); allowed -= take; return m.sent.D[k] + take; });
    const K = want.K.map((v, i) => m.sent.K[i] === 1 ? 1 : v);   // K: 0 → 1 | 2, và 2 → 1; đã là 1 thì giữ
    return { ...want, D, K, X: Math.max(m.sent.X, want.X) };
  },
  // Báo NGAY khi có người bị hạ trên máy này (không chờ chu kỳ 15 giây). Rules miễn khoảng cách 12 giây cho đúng lần đổi K (tối đa 6 lần/trận).
  koFlush() {
    const m = this.m; if (!m || m.ended) return;
    this.captureCurrent();
    if (m.flushing) { m.needAgain = true; return; }
    this.flush();
  },
  setK(r, val) {
    const m = this.m, cur = m.K[r];
    if (cur === 1 || cur === val || (cur === 2 && val !== 1)) return false;
    m.K[r] = val; return true;
  },
  async flush() {
    const m = this.m; if (!m || m.flushing || (m.ended && !m.quit)) return;
    m.flushing = true; m.lastTryMs = Date.now();
    const C = this.C(), FV = firebase.firestore.FieldValue;
    try {
      this.captureCurrent();
      const next = this.capped(this.vals());
      const koChanged = next.K.some((v, i) => v !== m.sent.K[i]);
      const gapOk = koChanged || Date.now() - m.lastWriteMs >= (C.MIN_FLUSH_GAP_SEC + 1) * 1000;
      let wrote = false;
      const beat = !m.z && Date.now() - m.lastWriteMs >= C.FLUSH_SEC * 1000;   // V6.11: nhịp tim — ghi dù không đổi để đối thủ biết mình còn online
      if ((this.keyOf(next) !== m.sentKey || beat) && gapOk && (next.X !== 2 || Date.now() >= m.claimBlockUntil)) {
        const claimWrite = next.X === 2 && m.sent.X !== 2;
        try {
          await m.ref.update({ [m.side]: { D1: next.D[0], D2: next.D[1], D3: next.D[2], S1: next.S[0], S2: next.S[1], S3: next.S[2], K1: next.K[0], K2: next.K[1], K3: next.K[2], Q: next.Q, Rn: next.Rn, Z: next.Z, X: next.X, T: FV.serverTimestamp() } });
          m.sent = next; m.sentKey = this.keyOf(next); m.lastWriteMs = Date.now(); m.offsetPending = true; wrote = true;
        } catch (e) {
          if (claimWrite && e.code === 'permission-denied') { m.claim = false; m.claimBlockUntil = Date.now() + 4000; console.warn('PvP: báo đối thủ bỏ trận bị từ chối (chưa đủ thời gian).'); }
          else throw e;
        }
      }
      m.dirty = this.keyOf(this.capped(this.vals())) !== m.sentKey;
      if (wrote && m.sent.X === 2 && !m.ended) { this.finishMatch(1, 'idle-win'); return; }
      if (!m.live && Date.now() - (m.lastPollMs || 0) >= 5000) {   // dự phòng khi listener không chạy: 1 lượt đọc mỗi 5 giây
        m.lastPollMs = Date.now();
        const snap = await m.ref.get({ source: 'server' });
        if (this.m !== m) return;
        if (snap.exists) this.readDoc(snap.data());
        this.afterRead();
      }
    } catch (e) {
      console.warn('PvP flush failed:', e);   // giá trị cộng dồn còn nguyên, chu kỳ sau gửi lại
    } finally {
      m.flushing = false;
      if (m.needAgain && !m.ended) { m.needAgain = false; setTimeout(() => this.flush(), 0); }
    }
  },
  // Nghe tài liệu trận bằng onSnapshot: nhận dữ liệu đối thủ NGAY khi họ ghi (kể cả báo bị hạ). Mỗi lần đối thủ ghi = 1 lượt đọc; không ghi thì không tốn đọc.
  listen() {
    const m = this.m;
    m.unsub = m.ref.onSnapshot(snap => {
      if (this.m !== m || m.ended || !snap.exists) return;
      m.live = true;
      this.readDoc(snap.data());
      this.afterRead();
    }, err => { console.warn('PvP listener lỗi, quay về đọc định kỳ:', err); m.live = false; m.unsub = null; });
  },
  readDoc(data) {
    const m = this.m, o = data[m.opp] || {}, mine = data[m.side];
    m.seen = { D: [o.D1 | 0, o.D2 | 0, o.D3 | 0], S: [o.S1 | 0, o.S2 | 0, o.S3 | 0], K: [o.K1 | 0, o.K2 | 0, o.K3 | 0], Q: o.Q | 0, Rn: o.Rn || 1, Z: o.Z | 0, X: o.X | 0, T: this.tsMs(o.T) || m.seen.T };
    if (m.offsetPending && mine && mine.T) { const t = this.tsMs(mine.T); if (t) { m.offset = t - m.lastWriteMs; m.offsetPending = false; } }   // chênh lệch giờ máy chủ − giờ máy (xấp xỉ)
  },
  afterRead() {
    const m = this.m, C = this.C(); if (!m || m.ended) return;
    if (m.seen.X === 1) { this.finishMatch(1, 'opp-quit'); return; }                  // đối thủ bỏ trận
    if (m.seen.X === 2 && !m.quit) { this.finishMatch(-1, 'idle-lose'); return; }     // bị báo không phản hồi (Rules đã kiểm tra bằng giờ máy chủ)
    if (m.phase === 'fight') this.applySeen();
    // Đối thủ im lặng quá ~2 chu kỳ (+ dự phòng) mà chưa xong → báo bỏ trận ở lần ghi kế tiếp.
    const idleMs = (C.IDLE_SEC + C.IDLE_GRACE_SEC) * 1000;
    const inGrace = Date.now() - m.startedAt < C.START_GRACE_SEC * 1000;   // máy đối thủ có thể còn đang tải
    if (!m.claim && !inGrace && m.seen.Z === 0 && m.seen.X === 0 && Date.now() + m.offset - m.seen.T > idleMs && Date.now() >= m.claimBlockUntil) m.claim = true;
    if (m.phase === 'settling') this.trySettle();
  },

  // Áp dữ liệu mới nhất của đối thủ vào hiệp đang đánh: HP đối thủ (sát thương mình gây + phần họ tự mất) và đòn đối thủ gây cho mình.
  applySeen() {
    const m = this.m, f = Adventure.combat;
    if (!m || m.phase !== 'fight' || !f || f.finished || m.ending) return;
    const r = m.round - 1;
    const oppHp = Math.max(0, Math.min(m.maxOpp, m.maxOpp - f.damageDealt - m.seen.S[r]));
    if (oppHp !== f.monsterHp) { f.monsterHp = oppHp; Stage.hp(f.monsterHp / f.maxMonsterHp, f.monsterHp, f.maxMonsterHp); }
    const delta = m.seen.D[r] - m.applied[r];
    if (delta > 0) { m.applied[r] = m.seen.D[r]; m.pendingHit += delta; this.queueHit(f, delta); }   // đòn của đối thủ đến trước (nếu hạ mình thì hiệp kết thúc ở đó)
    // Đối thủ tự báo đã bị hạ (K = 1, họ là người biết chính xác HP của họ) hoặc HP đối thủ theo dữ liệu về 0 → mình tung đòn kết liễu.
    if (f.monsterHp <= 0 || m.seen.K[r] === 1) this.finisher(f);
  },
  // Đòn kết liễu: máy nhận tin phát hoạt ảnh nhân vật mình đánh trúng đối thủ rồi mới kết thúc hiệp.
  finisher(f) {
    const m = this.m, A = Adventure;
    if (m.finishing) return;
    m.finishing = true;
    m.chain = m.chain.then(() => Stage.fx(true, 0, 0, () => {
      if (this.m !== m || m.ending || m.phase !== 'fight' || A.combat !== f) return;
      Effects.showAttack({}, 'hero', 'mob');
      Stage.popup('mob', 'Kết liễu!', 'ult');
      f.monsterHp = 0; Stage.hp(0, 0, f.maxMonsterHp); Stage.defeat();
      A.note(`${m.mon.name} đã gục! Bạn tung đòn kết liễu.`);
      this.endRound('ko-remote');
    })).catch(e => console.warn('PvP finisher failed:', e));
  },
  // Đối thủ tấn công (hoạt ảnh quái đánh) khi có sát thương gửi tới; xếp hàng để các lần đánh không chồng nhau.
  queueHit(f, delta) {
    const m = this.m, A = Adventure;
    m.chain = m.chain.then(() => Stage.fx(false, 0, 0, () => {
      m.pendingHit = Math.max(0, m.pendingHit - delta);
      if (this.m !== m || !A.active || A.combat !== f || f.finished || m.ending) return;
      // Sát thương đối thủ gửi tới được TRỪ THẲNG vào HP: không qua hiệu ứng nào của mình lẫn của đối thủ (đối thủ đã tính xong trên máy họ).
      Effects.showAttack({}, 'mob', 'hero');
      A.applyMonsterHit(f, { damage: delta });
      Stage.popup('hero', `-${this.fmt(delta)}`, 'ult');
      A.note(`${m.mon.name} tấn công bạn: -${this.fmt(delta)} HP.`);
      if (f.playerHp <= 0) { f.finished = true; Stage.playerDefeat(); this.endRound('hp'); return; }
      A.applyThorns(f);   // Gai góc khi bị tấn công; có thể hạ đối thủ (Adventure.applyThorns → Pvp.thornWin)
    })).catch(e => console.warn('PvP hit animation failed:', e));
  },
  resolve(correct, sofar, total) {
    const A = Adventure, m = this.m, fight = A.combat;
    A.stopTimer();
    if (!m || !fight || fight.finished || m.ending) return true;
    m.q++;
    if (!correct) {
      const hit = A.monsterHit(fight, false);
      return Stage.fx(false, sofar, total, () => {
        if (this.m !== m || !A.active || A.combat !== fight || fight.finished || m.ending) return;
        Effects.showAttack(hit, 'mob', 'hero');
        A.applyMonsterHit(fight, hit);
        const action = A.afterMonsterHit(fight, hit, 'trả lời sai');
        if (action === true) { this.endRound('hp'); return; }
        A.applyThorns(fight);
        A.afterTurn(fight);
      });
    }
    const atk = Effects.attack(fight, A.monsterStat('DEF'), fight.monsterHp, A.monster), damage = atk.damage, crit = atk.crit;
    return Stage.fx(true, sofar, total, () => {
      if (this.m !== m || !A.active || A.combat !== fight || fight.finished || m.ending) return;
      Effects.showAttack(atk, 'hero', 'mob');
      fight.damageDealt += damage;
      fight.monsterHp = Math.max(0, fight.monsterHp - damage);
      A.note(`${crit ? 'CHÍ MẠNG! ' : ''}Bạn gây ${this.fmt(damage)} sát thương${Effects.describe(atk)}.`);
      const stolen = Effects.lifesteal(fight, damage);
      if (stolen > 0) A.note(`Đoạt huyết: hồi ${stolen} HP.`);
      Stage.hp(fight.monsterHp / fight.maxMonsterHp, fight.monsterHp, fight.maxMonsterHp);
      if (fight.monsterHp === 0) { Stage.defeat(); this.endRound('ko'); } else A.afterTurn(fight);
    });
  },
  // Gai góc hạ đối thủ (Adventure.applyThorns gọi khi đang ở PvP).
  thornWin(fight) {
    if (!this.m) return;
    Stage.hp(0, 0, fight.maxMonsterHp); Stage.defeat();
    this.endRound('ko');
  },

  // ----- kết thúc hiệp / trận -----
  endRound(reason) {
    const m = this.m, A = Adventure;
    if (!m || m.ending || m.phase !== 'fight') return;
    m.ending = true; A.stopTimer();
    if (A.combat) A.combat.finished = true;
    // Báo ngay cho đối thủ: 'hp' = mình bị hạ (K = 1, do chính máy mình biết HP chính xác); 'ko' = mình tung đòn hạ đối thủ (K = 2, kèm sát thương mới nhất); 'ko-remote' = nhận tin từ họ nên không cần báo.
    const r = m.round - 1;
    if (reason === 'hp' ? this.setK(r, 1) : reason === 'ko' ? this.setK(r, 2) : false) this.koFlush();
    if (A.quizCtl) A.quizCtl.end({ pvpRound: reason });   // → afterRound
  },
  // Kết quả MỘT hiệp theo dữ liệu (dùng cho hiển thị cục bộ lẫn chốt cuối từ dữ liệu đã lưu): +1 mình thắng, −1 thua, 0 hòa.
  roundResult(r, myD, myS, oD, oS) {
    const m = this.m;
    const hpMe = Math.max(0, Math.min(m.maxMe, m.maxMe - oD[r] - myS[r])), hpOpp = Math.max(0, Math.min(m.maxOpp, m.maxOpp - myD[r] - oS[r]));
    if (hpMe <= 0 && hpOpp <= 0) return Math.sign(myD[r] - oD[r]);   // cùng về 0 HP: sát thương lớn hơn thắng
    if (hpMe <= 0) return -1;
    if (hpOpp <= 0) return 1;
    const pm = hpMe / m.maxMe, po = hpOpp / m.maxOpp;   // hết giờ: %HP cao hơn thắng
    if (Math.abs(pm - po) > 1e-9) return pm > po ? 1 : -1;
    return Math.sign(myD[r] - oD[r]);
  },
  // Kết thúc sau hiệp 2 nếu cùng một người thắng cả hai hiệp; ngược lại đánh hiệp 3. Tổng (thắng − thua) > 0 thắng, < 0 thua, = 0 hòa.
  outcome(res) {
    if (res.length >= 2 && res[0] !== undefined && res[1] !== undefined && res[0] !== 0 && res[0] === res[1]) return { over: true, result: res[0] };
    if (res.length >= 3 && res[2] !== undefined) return { over: true, result: Math.sign(res.reduce((s, x) => s + (x || 0), 0)) };
    return { over: false };
  },
  async afterRound(res, box) {
    const m = this.m, C = this.C();
    if (!m || m.ended) return;
    await Promise.race([m.chain, this.sleep(2500)]);   // chờ hoạt ảnh đòn đang chạy rồi mới chốt HP
    if (this.m !== m || m.ended) return;
    this.captureCurrent();
    const r = m.round - 1;
    m.results[r] = this.roundResult(r, m.D, m.S, m.seen.D, m.seen.S);
    m.phase = 'between';
    const out = this.outcome(m.results);
    let w = 0, l = 0; m.results.forEach(x => { if (x > 0) w++; else if (x < 0) l++; });
    const div = el('div', 'result');
    const label = m.results[r] > 0 ? 'THẮNG HIỆP' : m.results[r] < 0 ? 'THUA HIỆP' : 'HÒA HIỆP';
    div.append(el('h1', '', `Hiệp ${r + 1}: ${label}`), el('p', '', `Tỉ số hiệp: ${w} – ${l}`),
      el('p', 'save-status', out.over ? 'Đang chốt kết quả trận…' : `Hiệp ${r + 2} bắt đầu sau ${C.BETWEEN_SEC} giây…`));
    box.replaceChildren(div);
    this.updateBar();
    if (out.over) { this.finalize(); return; }
    setTimeout(() => { if (this.m === m && !m.ended && m.phase === 'between') this.startRound(r + 2); }, C.BETWEEN_SEC * 1000);
  },
  // Đã đánh xong phần của mình: ghi lần cuối (Z = 1) rồi chốt kết quả từ DỮ LIỆU ĐÃ LƯU của hai bên.
  finalize() {
    const m = this.m; if (!m || m.ended) return;
    m.phase = 'settling'; m.z = true; m.dirty = true; m.settleFrom = Date.now();
    Adventure.stopTimer(); Adventure.guard.uncover();
    this.updateBar();
  },
  trySettle() {
    const m = this.m, C = this.C(); if (!m || m.ended || m.phase !== 'settling' || m.dirty) return;
    const timeout = Date.now() - m.settleFrom > C.SETTLE_WAIT_SEC * 1000, status = document.querySelector('#quiz .save-status');
    const wait = text => { if (status) status.textContent = text; };
    if (!(m.seen.Z === 1 || m.seen.Rn >= 3) && !timeout) { wait('Đang chờ đối thủ chốt hiệp…'); return; }   // dữ liệu hiệp 1–2 của đối thủ chưa cuối cùng
    const ro = [0, 1, 2].map(r => this.roundResult(r, m.sent.D, m.sent.S, m.seen.D, m.seen.S));
    const needed = ro[0] !== 0 && ro[0] === ro[1] ? 2 : 3;
    if (needed === 3 && m.rounds < 3 && !timeout) {   // dữ liệu đã lưu cho thấy phải đánh hiệp 3 mà mình chưa đánh (do trễ đồng bộ): đánh bù
      m.results = ro.slice(0, 2); m.phase = 'between'; m.z = false; m.dirty = true;
      $('#quiz').replaceChildren(el('div', 'result', 'Dữ liệu đồng bộ cho thấy cần đánh hiệp 3…'));
      setTimeout(() => { if (this.m === m && !m.ended) this.startRound(3); }, 1500);
      return;
    }
    if (needed === 3 && !(m.seen.Z === 1) && !timeout) { wait('Đang chờ đối thủ chốt hiệp 3…'); return; }
    const out = this.outcome(needed === 2 ? ro.slice(0, 2) : ro);
    this.finishMatch(out.over ? out.result : 0, 'normal');
  },

  // ----- hiển thị kết quả + ghi thưởng -----
  finishMatch(result, kind) {
    const m = this.m, A = Adventure; if (!m || m.ended) return;
    m.ended = true; m.phase = 'done';
    clearInterval(m.tick); m.tick = null; if (m.unsub) { m.unsub(); m.unsub = null; }
    A.stopTimer(); A.active = false; A.guard.uncover();
    if (A.combat) A.combat.finished = true;
    if (A.quizCtl) A.quizCtl.end({ pvpOver: true });
    const box = $('#quiz');
    const why = { 'opp-quit': 'Đối thủ đã bỏ trận.', 'idle-win': 'Đối thủ không phản hồi nên bạn thắng cả trận.', 'idle-lose': 'Bạn không phản hồi quá lâu nên bị xử thua.', normal: '' }[kind] || '';
    const div = el('div', 'result'), status = el('p', 'save-status', 'Đang ghi kết quả…'), again = el('button', 'btn', 'PvP'), back = el('button', 'btn ghost', 'Về bản đồ');
    again.type = back.type = 'button';
    again.onclick = () => { this.cleanup(); renderLevels(); this.open(); };
    back.onclick = () => { this.cleanup(); renderLevels(); };
    div.append(el('h1', '', result > 0 ? 'CHIẾN THẮNG PVP!' : result < 0 ? 'BẠN ĐÃ THUA' : 'HÒA — TÍNH LÀ THẮNG'),
      el('p', '', `${why} Đối thủ: ${m.oppInfo.N}.`.trim()), status, again, back);
    box.replaceChildren(div);
    again.disabled = back.disabled = true;
    this.report(result, kind).then(info => {
      status.textContent = `${info.win ? '★ +' + (info.nextStar - info.star) : '★ −' + (info.star - info.nextStar)} sao (hiện ${info.nextStar} sao)`
        + (info.gold ? ` · +${this.fmt(info.gold)} Vàng` : '') + (info.crystal ? ` · +${info.crystal} Crystal` : '') + ` · Còn ${this.leftToday()} trận hôm nay.`;
    }).catch(e => {
      console.error('PvP report failed:', e);
      status.textContent = 'Không ghi được kết quả: ' + (e.code === 'permission-denied' ? 'máy chủ từ chối (quá nhanh hoặc rules chưa cập nhật).' : (e.message || 'lỗi không rõ'));
    }).finally(() => { again.disabled = back.disabled = false; });
  },
  // Ghi kết quả: 1 transaction (đọc tài liệu xếp hạng PvP + hồ sơ, ghi sao + Vàng/Crystal). Hòa tính như thắng. Bỏ trận/trận bỏ dở/bị xử thua do im lặng: −1 sao, không Vàng.
  async report(result, kind) {
    const C = this.C(), uid = Player.uid, rankRef = this.rankRef(), accRef = FirebaseService.getStudentRef(Player.u.cls, Player.u.name), FV = firebase.firestore.FieldValue, m = this.m;
    if (kind !== 'orphan' && m) { const wait = m.startedAt + (C.MIN_BATTLE_SEC + 2) * 1000 - Date.now(); if (wait > 0) await this.sleep(wait); }   // Rules: báo kết quả cách lúc bắt đầu ≥ MIN_BATTLE_SEC giây
    let info = null;
    const noReward = ['orphan', 'quit', 'idle-lose'].includes(kind);
    await FirebaseService.db.runTransaction(async t => {
      const rs = await t.get(rankRef), as = await t.get(accRef);
      if (!rs.exists || !as.exists) throw new Error('Không tìm thấy dữ liệu PvP.');
      const data = rs.data(), o = data[uid], cur = as.data();
      if (!o || (Number(o.Rs) || 0) >= (Number(o.Cnt) || 0)) throw new Error('Trận này đã được ghi kết quả.');
      if (cur.UID !== uid) throw new Error('Không thể xác minh hồ sơ học sinh.');
      const win = result >= 0 && !noReward, star = Number(o.Star_PvP) || C.START_STAR;
      const nextStar = win ? star + C.WIN_STAR : Math.max(C.MIN_STAR, star - C.LOSE_STAR);
      let gold = noReward ? 0 : Math.min(C.MAX_GOLD, Math.floor((win ? C.GOLD.win : C.GOLD.lose) * (1 + star / C.GOLD.starDiv)));
      let crystal = win ? Math.min(C.MAX_CRYSTAL, Math.floor(C.CRYSTAL.win * (1 + star / C.CRYSTAL.starDiv))) : 0;
      const next = { ...o, Star_PvP: nextStar, Rs: (Number(o.Rs) || 0) + 1, Wn: (Number(o.Wn) || 0) + (win ? 1 : 0), LE: FV.serverTimestamp() };
      t.update(rankRef, { [uid]: next });
      const fields = {};
      if (gold > 0) fields.Golds = (Number(cur.Golds) || 0) + gold;
      if (crystal > 0) fields.Crystals = (Number(cur.Crystals) || 0) + crystal;
      if (gold > 0 || crystal > 0) {
        const day = Player.withDay(cur, fields);   // trần ngày: cắt phần thưởng cho vừa (Rules PvP chỉ cần trong trần mỗi trận)
        if (day.capped) { gold = Math.min(gold, day.gold); crystal = Math.min(crystal, day.crystals); }
        fields.LastPvp = FV.serverTimestamp(); t.update(accRef, fields);
      }
      info = { win, star, nextStar, gold, crystal, fields, cur };
      this.doc = { ...data, [uid]: { ...next, LE: { toMillis: () => Date.now() } } };
    }).catch(e => { if (e.code === 'permission-denied') { const d = new Error('Máy chủ từ chối ghi kết quả PvP.'); d.code = e.code; throw d; } throw e; });
    this.at = Date.now();
    if (info.fields.LastPvp) Player.apply({ ...info.cur, ...info.fields, LastPvp: { toMillis: () => Date.now() } });
    return info;
  },

  // ----- rời trận / dọn dẹp -----
  // "Về bản đồ" giữa trận = BỎ TRẬN: thua (−1 sao, không Vàng). Cố gắng báo X = 1 để đối thủ thắng ngay (không bắt buộc: không ghi được thì đối thủ thắng sau ~36 giây im lặng).
  leave() {
    const m = this.m; if (!m) return;
    if (!m.ended) {
      let result = -1, kind = 'quit';
      if (m.phase === 'settling') { const out = this.outcome(m.results); if (out.over) { result = out.result; kind = 'normal'; } }   // đã đánh xong, chỉ chờ chốt: dùng kết quả cục bộ
      m.ended = true; m.quit = kind === 'quit';
      if (m.quit) {   // V6.11: báo bỏ trận NGAY (Rules miễn khoảng cách tối thiểu cho lần đổi X)
        const s = m.sent;
        m.ref.update({ [m.side]: { D1: s.D[0], D2: s.D[1], D3: s.D[2], S1: s.S[0], S2: s.S[1], S3: s.S[2], K1: s.K[0], K2: s.K[1], K3: s.K[2], Q: s.Q, Rn: s.Rn, Z: s.Z, X: 1, T: firebase.firestore.FieldValue.serverTimestamp() } }).catch(() => { /* đối thủ tự phát hiện im lặng */ });
      }
      this.report(result, kind).catch(e => console.warn('PvP leave report failed:', e));
    }
    this.cleanup();
  },
  // V6.11: đóng/tải lại tab giữa trận → báo X = 1 ngay nếu kịp (không bắt buộc: không kịp thì đối thủ thắng sau ~10 giây im lặng).
  quitBeacon() {
    const m = this.m; if (!m || m.ended || m.quit || m.phase === 'settling') return;
    m.quit = true;
    const s = m.sent;
    try { m.ref.update({ [m.side]: { D1: s.D[0], D2: s.D[1], D3: s.D[2], S1: s.S[0], S2: s.S[1], S3: s.S[2], K1: s.K[0], K2: s.K[1], K3: s.K[2], Q: s.Q, Rn: s.Rn, Z: s.Z, X: 1, T: firebase.firestore.FieldValue.serverTimestamp() } }).catch(() => {}); } catch (e) { /* bỏ qua */ }
  },
  cleanup() {
    const m = this.m; if (m) { clearInterval(m.tick); m.tick = null; m.ended = true; if (m.unsub) { m.unsub(); m.unsub = null; } }
    this.stopWait();
    this.m = null;
    $('#raid-bar').hidden = true; $('#raid-top-btn').style.display = ''; $('#screen-game').classList.remove('is-pvp');
    Adventure.stopTimer(); Adventure.active = false; Adventure.guard.uncover();
  }
};
window.addEventListener('pagehide', () => { try { if (typeof Pvp !== 'undefined') Pvp.quitBeacon(); } catch (e) { /* bỏ qua */ } });
