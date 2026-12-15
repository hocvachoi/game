// V4/V6.6: Boss Raid — cả khối cùng đánh Boss (HP chung). GIÁO VIÊN MỞ RAID Ở TRANG ADMIN (mysite): chọn MỘT khối, mở bao nhiêu lần/ngày cũng được, không còn lịch/giờ cố định.
// Admin ghi tài liệu config/raidOpen = { Grade, Id (yyyymmddHHMM giờ VN), Open, OpenedAt }; mỗi lần mở là một ĐỢT mới (HP/xếp hạng/thưởng riêng), mỗi đợt CHỈ 1 Boss.
// Luồng: học sinh bấm Raid → đọc config/raidOpen (1 lượt, nhớ OPEN_CACHE_SEC giây); đúng khối và đang mở thì vào Boss raids/<khối>_<Id>_1.
// Boss xuất hiện khi có START_PLAYERS người (hiện TẠM = 1), tối đa MAX_PLAYERS (70) người và BOSS_MIN (15) phút (hết giờ mà chưa hạ = THẤT BẠI);
// Boss bị hạ (hoặc hết giờ) thì đợt kết thúc — muốn đánh tiếp phải chờ admin mở đợt mới. Thưởng (admin chốt): hạ Boss = đủ thưởng; thất bại = 50% và không có trang bị.
// V6.11 — Cách tiết kiệm đọc/ghi (Firestore):
//  - CẢ BOSS TRONG MỘT TÀI LIỆU raids/<id> = { MaxHP, Damage, Players, StartAt, DefeatedAt?, P: { <UID>: { n, d, t, f? } } } (không còn tài liệu con players/).
//    Mỗi lần gửi = 1 GHI (increment nguyên tử Damage + P.<UID>.d, nhiều người gửi cùng lúc không ghi đè nhau) + 1 ĐỌC (lấy HP chung và cả bảng P). Rules không tốn lượt đọc.
//  - Chu kỳ gửi/đọc = FLUSH_SEC (30s). GIAI ĐOẠN CUỐI (mất ≥ END_PCT% HP và ước tính gục trong ≤ END_ETA_SEC giây) → END_FLUSH_SEC (10s) để báo hạ Boss nhanh.
//  - Máy nào hạ Boss ghi raids/<id>/signals/defeat (cùng batch với DefeatedAt); các máy khác nghe tài liệu nhỏ đó (onSnapshot) → KẾT THÚC NGAY và gửi NỐT sát thương
//    còn lại (lượt CUỐI: f = true, miễn khoảng cách tối thiểu, mỗi người đúng 1 lần) rồi mới xem kết quả.
//  - Bảng top 20 lấy từ trường P của lần đọc gần nhất (0 lượt đọc thêm). Trong trận bảng bị CHE (CONFIG.RAID.SHOW_TOP_IN_BATTLE = false), chỉ hiện sau khi trận kết thúc.
//  - Sát thương tính NGAY TRÊN TRÌNH DUYỆT (cùng công thức Adventure). Ít người thì tăng sát thương: dưới 10 người, mỗi người thiếu +10% (đọc từ Players).
//  - Hiệu ứng "đồng đội đang đánh": phần sát thương của NGƯỜI KHÁC giữa hai lần đọc chia ngẫu nhiên thành nhiều con số nhỏ gắn nickname lấy từ P (không tốn đọc);
//    tổng đúng dữ liệu thật, từng con số/nickname chỉ là MINH HỌA.
//  - Boss đánh người chơi khi trả lời sai VÀ phản công theo ANSWER_TIMEOUT_SEC trong JSON của Boss (đồng hồ tại trình duyệt, KHÔNG đồng bộ). Bị hạ gục → hồi sinh sau REVIVE_SEC giây.
// Phần thưởng: giáo viên chốt ở trang admin (phiếu rewards/<UID>/vouchers/raid_<id>) theo hạng sát thương TOP 20.
const Raid = {
  hold: 0, names: [], fxTimers: [],   // hold = sát thương đồng đội đã biết nhưng chưa "phát" hiệu ứng (hiển thị mượt)
  inflight: 0, lastP: null, samples: [], fast: false, finalSent: false,
  running: false, waiting: false, opening: false, ended: false, raidId: null, slot: 1, maxHp: 0, bossDamage: 0, players: 0, pending: 0, myTotal: 0,
  startMs: 0, defeatedMs: 0, defeatTried: false, lastFlushMs: 0, lastTryMs: 0, world: null, bossDef: null, questions: null, lobbyTimer: null, lobbyFrom: 0, nextTimer: null,
  boss: null, bossRef: null, playerRef: null, unsubSignal: null, remoteBusy: false, hpView: null, hpTarget: 0, hpRaf: 0, hpLast: 0, hpTau: 0, tick: null, reviveTimer: null, flushing: false, drain: null, topCache: null, cache: {},
  R() { return CONFIG.RAID; },

  // ----- ĐỢT RAID DO ADMIN MỞ: config/raidOpen { Grade, Id, Open, OpenedAt }. Đọc 1 lượt mỗi lần bấm vào Raid, nhớ OPEN_CACHE_SEC giây trong bộ nhớ. -----
  sess: null, sessAt: 0, sid: null,
  async loadOpen(force) {
    if (!force && this.sessAt && Date.now() - this.sessAt < this.R().OPEN_CACHE_SEC * 1000) return;
    const snap = await FirebaseService.db.collection('config').doc('raidOpen').get();
    this.sess = snap.exists ? snap.data() : null;
    this.sessAt = Date.now();
  },
  tsMs(ts) { return ts && ts.toMillis ? ts.toMillis() : 0; },
  secondsLeft() { return (this.startMs + this.R().BOSS_MIN * 60000 - Date.now()) / 1000; },   // thời gian còn lại của Boss đang đánh
  mmss(ms) { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; },
  fmt(n) { return Math.round(n).toLocaleString('vi-VN'); },
  sleep(ms) { return new Promise(r => setTimeout(r, ms)); },
  damageMult() { const R = this.R(); return 1 + Math.max(0, R.FEW_PLAYERS_UNTIL - this.players) * R.FEW_PLAYERS_BONUS; },   // thiếu người → tăng sát thương

  // ----- vào trận -----
  async open() {
    if (this.running || this.waiting || this.opening) return;
    if (!FirebaseService.configured) { setMsg(FirebaseService.errorMessage, true); return; }
    const grade = String(Player.u.cls), world = WorldMap.world;
    if (!world) { setMsg('Chưa tải được bản đồ của khối. Hãy thử lại.', true); return; }
    this.opening = true; setMsg('Đang kiểm tra Boss Raid…');
    try {
      const target = await this.target(grade);   // games/raid-auto.js: Boss giáo viên mở (ưu tiên) hoặc Boss tự động 18h–22h
      if (!target) return;
      this.sid = target.sid; this.target_ = target;
      setMsg('Đang vào Boss Raid…');
      const [bossList, questions] = await Promise.all([this.loadBossList(), this.loadRaidQuestions(world)]);
      if (!questions.length) throw new Error('Chưa có câu hỏi nào trong Dungeon_1.xlsx / Dungeon_2.xlsx của khối này.');
      const bossDef = await this.loadBoss(this.pickBossEntry(bossList, grade, this.sid));   // Boss của đợt: random theo (khối, mã đợt) — mọi máy cùng kết quả
      this.world = world; this.bossDef = bossDef; this.questions = questions;
      const bossSid = this.sid;
      let phase;
      try { phase = await this.join(grade); }
      catch (e) {
        if (e.code !== 'permission-denied' || !target.create) throw e;
        this.target_ = await this.target(grade); if (!this.target_) return;   // hai máy tạo cùng lúc: đọc lại rồi vào Boss đã có
        this.sid = this.target_.sid; phase = await this.join(grade);
      }
      if (this.sid !== bossSid) this.bossDef = await this.loadBoss(this.pickBossEntry(bossList, grade, this.sid));   // vào Boss người khác vừa tạo: đúng hình Boss của đợt đó
      setMsg('');
      if (phase === 'lobby') this.lobby(); else await this.start();
    } catch (e) {
      console.error('Raid open failed:', e);
      this.sessAt = 0;   // lần sau đọc lại trạng thái mở
      setMsg(e.code === 'permission-denied'
        ? 'Không vào được Boss Raid (đợt đã đóng hoặc firestore.rules chưa được cập nhật). Hãy thử lại sau.'
        : 'Không vào được Boss Raid: ' + (e.message || 'lỗi không rõ'), true);
    } finally { this.opening = false; }
  },
  // HP tối đa của Boss: ưu tiên raid_boss.json → HP_BY_GRADE[khối] (nếu có) rồi stats.HP; không hợp lệ thì dùng CONFIG.RAID.BOSS_HP. Rules chỉ chấp nhận 1.000–5.000.000.
  bossHp(grade) {
    const d = this.bossDef || {}, by = d.HP_BY_GRADE || {}, pick = [by[grade], d.stats && d.stats.HP].map(Number).find(n => Number.isFinite(n) && n > 0);
    return pick ? Math.min(5000000, Math.max(1000, Math.round(pick))) : this.R().BOSS_HP[grade];
  },
  // ----- NHIỀU BOSS -----
  // assets/raid/raid_bosses.json = { bosses: [ { key, file, grades? }, … ] }. Thiếu/lỗi file → dùng một Boss duy nhất CONFIG.RAID.BOSS_FILE.
  async loadBossList() {
    if (this.cache.bossList) return this.cache.bossList;
    let list = [];
    try {
      const r = await fetch(this.R().BOSS_LIST_FILE);
      if (r.ok) {
        const j = await r.json();
        list = (Array.isArray(j.bosses) ? j.bosses : []).filter(b => b && /^[A-Za-z0-9_-]{1,32}$/.test(String(b.key)) && typeof b.file === 'string' && b.file)
          .map(b => ({ key: String(b.key), file: b.file, grades: Array.isArray(b.grades) ? b.grades.map(String) : [] }));
      }
    } catch (e) { console.warn('Không đọc được danh sách Boss, dùng Boss mặc định:', e); }
    if (!list.length) list = [{ key: 'raid_boss', file: this.R().BOSS_FILE, grades: [] }];
    return (this.cache.bossList = list);
  },
  hash32(text) { let h = 2166136261; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; },
  // Chọn Boss cho đợt (khối, mã đợt): random theo "hạt giống" nên mọi máy tính ra CÙNG kết quả, không cần ghi gì lên Firestore.
  pickBossEntry(list, grade, sid) {
    const eligible = list.filter(b => !b.grades.length || b.grades.includes(grade)), pool = eligible.length ? eligible : list;
    return pool.length === 1 ? pool[0] : pool[this.hash32(`${grade}_${sid}_boss`) % pool.length];
  },
  async loadBoss(entry) {
    this.cache.boss = this.cache.boss || {};
    if (this.cache.boss[entry.key]) return this.cache.boss[entry.key];
    const r = await fetch(entry.file);
    if (!r.ok) throw new Error(`Không tải được ${entry.file} (${r.status}).`);
    const data = await r.json();
    if (!StageMonster.validate(data)) throw new Error(`${entry.file} không hợp lệ (cần name, stats, sprites.idle/attack).`);
    const boss = { ...data, key: 'raid_' + entry.key, stats: { CRIT: 0, ...data.stats } };
    return (this.cache.boss[entry.key] = Monster.create(boss));
  },
  counterSec() {
    const seconds = Number(this.bossDef && this.bossDef.ANSWER_TIMEOUT_SEC);
    return Number.isFinite(seconds) && seconds > 0 ? seconds : CONFIG.GAME.ANSWER_TIMEOUT_SEC;
  },
  bossTitle() { return String((this.bossDef && this.bossDef.name) || 'Boss Raid').toUpperCase(); },
  bossBackground() { return (this.bossDef && this.bossDef.background) || this.world.stages[0].background; },   // mỗi Boss có thể khai báo "background" riêng
  // Câu hỏi BOSS RAID = Dungeon_1.xlsx + Dungeon_2.xlsx của thế giới (khối) đó (1 lần tải mỗi phiên). Dùng đường dẫn `world.dungeons[].file`.
  async loadRaidQuestions(world) {
    const key = 'raid:' + world.id;
    if (this.cache[key]) return this.cache[key];
    const lists = await Promise.all(world.dungeons.filter(d => d.file).map(async d => {
      const r = await fetch(d.file);
      if (!r.ok) throw new Error(`Không đọc được ${d.file} (${r.status}).`);
      return Quiz.parse(await r.arrayBuffer());
    }));
    return (this.cache[key] = lists.flat());
  },
  // Câu hỏi = TOÀN BỘ file Excel của mọi ải trong thế giới của khối (1 lần tải mỗi phiên). Chỉ còn dùng cho Ranked (Boss Raid dùng loadRaidQuestions).
  async loadQuestions(world) {
    if (this.cache[world.id]) return this.cache[world.id];
    const stages = world.stages.filter(s => WorldMap.hasQuestions(s));
    const lists = await Promise.all(stages.map(async s => {
      const r = await fetch(s.file);
      if (!r.ok) throw new Error(`Không đọc được ${s.file} (${r.status}).`);
      return Quiz.parse(await r.arrayBuffer());
    }));
    return (this.cache[world.id] = lists.flat());
  },
  // Vào Boss: 1 transaction (đọc Boss + tài liệu của mình, ghi Players+1 và tạo tài liệu người chơi cùng lúc; Rules kiểm tra chéo).
  // Người đầu tiên tạo Boss; người thứ START_PLAYERS bấm vào thì máy chủ ghi StartAt (Boss xuất hiện).
  // Trả về 'lobby' (Boss 1 chưa đủ người) hoặc 'run' (đã bắt đầu).
  async join(grade) {
    const R = this.R(), db = FirebaseService.db, FV = firebase.firestore.FieldValue, T = this.target_, slot = T.slot, auto = slot === 2;
    const pointer = auto ? this.pointerDoc(grade) : null;
    let id = `${grade}_${this.sid}_${slot}`, sid = this.sid;
    if (this.raidId !== id) { this.pending = 0; this.myTotal = 0; this.lastP = null; this.samples = []; this.fast = false; this.finalSent = false; this.inflight = 0; this.lastFlushMs = 0; this.startMs = 0; this.defeatedMs = 0; this.defeatTried = false; }
    this.raidId = id; this.slot = slot;
    this.bossRef = db.collection('raids').doc(id);
    const mineNew = () => ({ n: Player.data.nick, d: 0, t: FV.serverTimestamp() });
    const info = await db.runTransaction(async t => {
      let create = !auto;
      if (auto && T.create) {   // người khác vừa tạo Boss trước → vào Boss đó thay vì tạo thêm
        const ps = await t.get(pointer), latest = ps.exists ? String(ps.data().Id) : '';
        create = latest === T.prevId;
        sid = create ? this.sid : latest; id = `${grade}_${sid}_2`; this.bossRef = db.collection('raids').doc(id);
      }
      const bs = await t.get(this.bossRef);   // V6.11: chỉ 1 lượt đọc (Boss + P nằm chung một tài liệu)
      if (!bs.exists) {
        if (!create) throw new Error(this.cooldownText());
        const base = { MaxHP: this.bossHp(grade), Damage: 0, Players: 1, Slot: slot, CreatedAt: FV.serverTimestamp() };
        const startNow = auto || R.START_PLAYERS <= 1;   // Boss tự động hoặc chỉ cần 1 người: bắt đầu ngay lúc tạo
        if (auto) t.set(pointer, { Id: sid, At: FV.serverTimestamp() });
        if (startNow) base.StartAt = FV.serverTimestamp();
        t.set(this.bossRef, { ...base, P: { [Player.uid]: mineNew() } });
        return { b: { MaxHP: base.MaxHP, Damage: 0, Players: 1, P: {} }, startedNow: startNow };
      }
      const b = bs.data(), start = this.tsMs(b.StartAt), P = b.P || {};
      if (b.DefeatedAt || (start && Date.now() >= start + R.BOSS_MIN * 60000)) throw new Error(auto ? this.cooldownText() : 'Đợt Boss Raid này đã kết thúc. Hãy chờ giáo viên mở đợt mới.');
      if (P[Player.uid]) return { b, mine: P[Player.uid], startedNow: false };   // vào lại: không ghi gì
      if ((b.Players || 0) >= R.MAX_PLAYERS) throw new Error(`Boss đã đủ ${R.MAX_PLAYERS} người. Hãy chờ Boss tiếp theo.`);
      const upd = { Players: (b.Players || 0) + 1, ['P.' + Player.uid]: mineNew() };
      let startedNow = false;
      if (!start && upd.Players >= R.START_PLAYERS) { upd.StartAt = FV.serverTimestamp(); startedNow = true; }
      t.update(this.bossRef, upd);
      return { b: { ...b, Players: upd.Players }, startedNow };
    });
    const b = info.b;
    this.sid = sid; this.raidId = id; this.slot = slot;
    if (auto) this.countBoss(id);
    this.addPending(id);   // nhớ để nhận thưởng kể cả khi rời trận / tải lại trang (cả Boss giáo viên mở)
    this.maxHp = Number(b.MaxHP) || this.bossHp(grade);
    this.bossDamage = Number(b.Damage) || 0;
    this.players = Number(b.Players) || 1;
    this.startMs = this.tsMs(b.StartAt) || (info.startedNow ? Date.now() : 0);
    this.defeatedMs = this.tsMs(b.DefeatedAt);
    this.setP(b.P);
    if (info.mine) { this.myTotal = Number(info.mine.d) || 0; this.lastFlushMs = this.tsMs(info.mine.t) || Date.now(); }
    else this.lastFlushMs = Date.now();
    this.lastTryMs = Date.now(); this.samples = [{ t: Date.now(), d: this.bossDamage }];
    return this.startMs ? 'run' : 'lobby';
  },
  remaining() { return Math.max(0, this.maxHp - this.bossDamage - this.pending); },

  // ----- phòng chờ Boss 1 (cần START_PLAYERS người) -----
  lobby() {
    const A = Adventure, R = this.R();
    A.teardown(); A.active = false;
    this.waiting = true; this.lobbyFrom = Date.now();
    $('#hud-nick').textContent = Player.data.nick; Player.renderHud();
    show('screen-game');
    Stage.init({ background: this.bossBackground(), monster: this.bossDef, character: CONFIG.selectedCharacter, raid: true });
    Stage.reset(); Stage.hp(1, '???', '???');
    $('#raid-bar').hidden = true; $('#raid-top').hidden = true;
    this.drawLobby(false);
    clearInterval(this.lobbyTimer);
    this.lobbyTimer = setInterval(() => this.pollLobby(), R.LOBBY_POLL_SEC * 1000);
  },
  drawLobby(timedOut) {
    const R = this.R(), box = $('#quiz'), div = el('div', 'result');
    div.append(el('h1', '', 'PHÒNG CHỜ BOSS RAID'),
      el('div', 'score', `${this.players}/${R.START_PLAYERS} người`),
      el('p', '', timedOut
        ? 'Chưa đủ người sau thời gian chờ. Bạn có thể chờ tiếp hoặc quay lại sau (chỉ khi admin còn mở đợt).'
        : `Boss xuất hiện khi có ${R.START_PLAYERS} người bấm vào. Hãy rủ bạn cùng khối! Màn hình tự cập nhật mỗi ${R.LOBBY_POLL_SEC} giây.`));
    if (timedOut) {
      const again = el('button', 'btn', 'Chờ tiếp'); again.type = 'button';
      again.onclick = () => { this.lobbyFrom = Date.now(); this.drawLobby(false); clearInterval(this.lobbyTimer); this.lobbyTimer = setInterval(() => this.pollLobby(), R.LOBBY_POLL_SEC * 1000); };
      div.append(again);
    }
    box.replaceChildren(div);
  },
  // Mỗi LOBBY_POLL_SEC giây: 1 lượt đọc tài liệu Boss (xem đã đủ người/đã có StartAt chưa). Tối đa LOBBY_MAX_MIN phút.
  async pollLobby() {
    if (!this.waiting || this.polling) return;
    this.polling = true;
    try {
      if (Date.now() - this.lobbyFrom > this.R().LOBBY_MAX_MIN * 60000) { clearInterval(this.lobbyTimer); this.drawLobby(true); return; }
      const snap = await this.bossRef.get();
      if (!this.waiting || !snap.exists) return;
      const d = snap.data();
      this.players = Number(d.Players) || this.players;
      this.maxHp = Number(d.MaxHP) || this.maxHp; this.bossDamage = Number(d.Damage) || 0; this.setP(d.P);
      const start = this.tsMs(d.StartAt);
      if (start) { this.startMs = start; clearInterval(this.lobbyTimer); this.waiting = false; await this.start(); }
      else this.drawLobby(false);
    } catch (e) { console.warn('Lobby poll failed:', e); } finally { this.polling = false; }
  },

  // ----- chiến đấu (dùng lại Adventure/Stage/Quiz) -----
  async start() {
    const A = Adventure, world = this.world, bossDef = this.bossDef, questions = this.questions;
    clearInterval(this.lobbyTimer); this.waiting = false;
    this.running = true; this.ended = false; this.boss = bossDef;
    if (!this.running) return;   // người chơi đã rời trong lúc chờ đọc
    A.teardown();
    A.raid = this; A.world = world; A.monster = bossDef; A.monsterPool = [bossDef];
    A.level = { kind: 'raid', index: 0, key: '', background: this.bossBackground() };
    $('#hud-nick').textContent = Player.data.nick; Player.renderHud();
    A.active = true; A.guard.bind(); A.guard.reset();
    show('screen-game');
    Stage.init({ background: A.level.background, monster: bossDef, character: CONFIG.selectedCharacter, raid: true });
    Stage.reset();
    const stats = Player.stats(), maxPlayerHp = Math.max(1, stats.HP);
    A.combat = { playerStats: stats, maxPlayerHp, playerHp: maxPlayerHp, monster: bossDef, maxMonsterHp: this.maxHp, monsterHp: this.remaining(),
      monsterKills: 0, damageDealt: 0, finished: false, downed: false };
    Stage.playerHp(1, maxPlayerHp, maxPlayerHp);
    this.hpView = null; this.hpTau = 0; this.remoteBusy = false;
    const bar = document.querySelector('#mobhp i'); if (bar) bar.style.transition = 'none';   // thanh HP tự tụt dần bằng hpStep, không dùng steps() của CSS
    this.drawHp();
    this.bindBar();
    this.clearFx();
    this.listenDefeat();
    $('#raid-bar').hidden = false; $('#raid-top').hidden = true;
    const topBtn = $('#raid-top-btn'); if (topBtn) topBtn.style.display = this.R().SHOW_TOP_IN_BATTLE ? '' : 'none';   // V6.11: che top sát thương trong trận
    this.nextCounterAt = Date.now() + this.counterSec() * 1000;
    this.ultDone = this.ultStage();   // vào trễ: không bù các kỹ năng cuối đã tung
    clearInterval(this.tick);
    this.tick = setInterval(() => this.onTick(), 1000);
    this.onTick();
    const box = $('#quiz');
    A.quizCtl = Quiz.run(Quiz.pick(questions, questions.length), box, {
      loop: true,
      // không dùng đồng hồ "quá giờ trả lời" của Adventure: Boss phản công theo đồng hồ riêng (onTick)
      result: (ok, sofar, total) => this.resolve(ok, sofar, total),
      finish: res => this.finish(res, box)
    });
  },
  // V6.9: đặt MỤC TIÊU cho thanh HP; hpStep làm thanh tụt dần (ease) về mục tiêu thay vì nhảy bậc.
  // snap = true: thanh HP tụt NGAY về mục tiêu (dùng khi hiện số sát thương của đồng đội: máu mất đúng lúc thông báo hiện).
  drawHp(snap) {
    const left = this.remaining();
    this.hpTarget = Math.min(this.maxHp, left + this.hold);   // trừ dần phần sát thương đồng đội chưa phát hiệu ứng
    if (this.hpView === null) this.hpView = this.hpTarget;
    const mine = $('#raid-mine'); if (mine) mine.textContent = `Sát thương của bạn: ${this.fmt(this.myTotal + this.pending)}`;
    if (snap || document.visibilityState !== 'visible') { this.hpView = this.hpTarget; this.paintHp(); return; }   // snap / tab ẩn (rAF bị dừng): vẽ thẳng
    if (!this.hpRaf) { this.hpLast = performance.now(); this.hpRaf = requestAnimationFrame(t => this.hpStep(t)); }
  },
  paintHp() { Stage.hp(this.hpView / this.maxHp, this.fmt(this.hpView), this.fmt(this.maxHp)); },
  hpStep(now) {
    this.hpRaf = 0;
    if (!this.running && !this.waiting) return;
    const dt = Math.min(0.25, Math.max(0, (now - this.hpLast) / 1000)); this.hpLast = now;
    const tau = this.hpTau || this.R().HP_DRAIN_TAU_SEC, diff = this.hpTarget - this.hpView;
    this.hpView = Math.abs(diff) < 1 ? this.hpTarget : this.hpView + diff * (1 - Math.exp(-dt / tau));
    this.paintHp();
    if (this.hpView !== this.hpTarget) this.hpRaf = requestAnimationFrame(t => this.hpStep(t));
  },
  onTick() {
    if (!this.running) return;
    const s = Math.floor(this.secondsLeft()), mult = this.damageMult();
    $('#raid-time').textContent = `Boss Raid · còn ${Math.floor(Math.max(0, s) / 60)}:${String(Math.max(0, s % 60)).padStart(2, '0')}${mult > 1 ? ` · +${Math.round((mult - 1) * 100)}% sát thương (ít người)` : ''}`;
    if (s <= 0) { this.end('time'); return; }   // hết giờ mà chưa hạ = thất bại
    this.counterTick();
    this.checkUlt();
    if (!this.flushing && Date.now() - this.lastTryMs >= this.cycleSec() * 1000) this.flush();
  },
  cycleSec() { const R = this.R(); return this.fast ? R.END_FLUSH_SEC : R.FLUSH_SEC; },
  // Giai đoạn cuối: đã mất ≥ END_PCT% HP và, theo tốc độ giữa hai lần đọc gần nhất, sẽ gục trong ≤ END_ETA_SEC giây.
  updateFast() {
    const R = this.R(), s = this.samples; this.fast = false;
    if (s.length < 2 || this.bossDamage >= this.maxHp) return;
    const a = s[s.length - 2], b = s[s.length - 1], dt = (b.t - a.t) / 1000, rate = dt > 0 ? (b.d - a.d) / dt : 0;
    if (this.bossDamage * 100 >= this.maxHp * R.END_PCT && rate > 0 && (this.maxHp - this.bossDamage) / rate <= R.END_ETA_SEC) this.fast = true;
  },
  // Ghi nhận bảng P (sát thương từng người) từ lần đọc gần nhất: dùng cho nickname đồng đội và bảng top 20 (không tốn đọc).
  setP(P) {
    if (!P || typeof P !== 'object') return;
    this.lastP = P;
    this.names = Object.entries(P).filter(([id, v]) => id !== Player.uid && v && v.n).map(([, v]) => String(v.n));
  },
  topRows() {
    return Object.entries(this.lastP || {}).map(([id, v]) => ({ id, nick: (v && v.n) || '?', damage: Number(v && v.d) || 0 }))
      .filter(r => r.damage > 0).sort((a, b) => b.damage - a.damage || (a.id < b.id ? -1 : 1)).slice(0, this.R().TOP);
  },
  // Chia `total` thành các phần ngẫu nhiên, mỗi phần gắn một nickname và hiện dạng số bay lên Boss, rải đều trong một chu kỳ.
  playOthers(total) {
    this.settleFx();   // V6.11: phần của đợt trước chưa kịp hiện thì TRỪ HẾT vào HP trước khi nhận đợt mới (không bỏ sót, không dồn cục)
    const R = this.R(), n = Math.max(1, Math.min(24, Math.ceil(total / 300), total));
    const weights = Array.from({ length: n }, () => 0.4 + Math.random()), sum = weights.reduce((a, b) => a + b, 0);
    const parts = weights.map(w => Math.max(1, Math.floor(total * w / sum)));
    parts[parts.length - 1] += total - parts.reduce((a, b) => a + b, 0);   // đảm bảo tổng đúng bằng dữ liệu thật
    const pool = this.names.length ? this.names : ['Đồng đội'];
    this.hold = total; this.drawHp(true);   // HP đã trừ hết phần của đợt trước; phần của đợt này được giữ lại, trừ dần cùng từng số hiện ra
    this.fxPending = parts.map(part => ({ part, nick: pool[Math.floor(Math.random() * pool.length)], done: false }));
    this.fxPending.forEach((p, i) => {
      const at = (i + Math.random() * 0.8) / n * this.cycleSec() * 900;   // rải trong ~90% chu kỳ
      this.fxTimers.push(setTimeout(() => {
        if (!this.running || p.done) return;
        p.done = true;
        this.hold = Math.max(0, this.hold - p.part);
        this.spawnFloat(p.nick, p.part);
        this.drawHp(true);   // máu mất NGAY khi số sát thương hiện
      }, at));
    });
  },
  // Kết thúc sớm đợt hiệu ứng đồng đội trước: hủy hẹn giờ, phần chưa hiện được TRỪ NGAY vào HP (hold = 0) và hiện nhanh tối đa 6 số.
  settleFx() {
    this.fxTimers.forEach(clearTimeout); this.fxTimers = [];
    const rest = (this.fxPending || []).filter(p => !p.done);
    rest.forEach(p => { p.done = true; });
    this.hold = 0; this.fxPending = [];
    rest.slice(0, 6).forEach((p, i) => this.fxTimers.push(setTimeout(() => { if (this.running) this.spawnFloat(p.nick, p.part); }, i * 120)));
    this.drawHp(true);
  },
  // ----- V6.9: MÁY KHÁC HẠ BOSS → báo ngay (giống PvP). Nghe MỘT tài liệu nhỏ raids/<id>/signals/defeat: ~1 lượt đọc khi gắn + 1 lượt khi có tin, mỗi máy. -----
  listenDefeat() {
    if (this.unsubSignal) { try { this.unsubSignal(); } catch (e) { /* bỏ qua */ } this.unsubSignal = null; }
    if (!this.bossRef) return;
    this.unsubSignal = this.bossRef.collection('signals').doc('defeat').onSnapshot(
      snap => { if (snap.exists) this.onDefeatSignal(snap.data() || {}); },
      e => console.warn('Raid defeat signal failed:', e));   // lỗi nghe: vẫn còn chu kỳ đồng bộ 90s làm dự phòng
  },
  onDefeatSignal(d) {
    const A = Adventure, fight = A.combat;
    if (!this.running || this.ended || !fight || fight.finished) return;
    const who = String(d.Nick || 'Đồng đội');
    this.bossDamage = Math.max(this.bossDamage, this.maxHp); this.defeatedMs = this.defeatedMs || Date.now(); this.defeatTried = true;   // Boss đã gục theo máy chủ
    // GOM sát thương của đòn đang bay (đã tính nhưng chưa chạm đích) vào phần chờ gửi, để lượt gửi CUỐI không mất đòn nào.
    if (this.inflight > 0) { this.pending += this.inflight; fight.damageDealt += this.inflight; this.inflight = 0; }
    this.clearFx(); this.hpTau = this.R().DEFEAT_TAU_SEC; this.drawHp();
    this.showUltBanner(`🏆 ${who} đã tung đòn kết liễu ${this.boss.name}!`);
    A.note(`${who} đã hạ ${this.boss.name}!`);
    try { Stage.popup('mob', 'Kết liễu!', 'ult'); Stage.defeat(); } catch (e) { /* hiệu ứng lỗi không chặn kết thúc */ }
    this.end('boss');   // kết thúc NGAY (không chờ hoạt ảnh); finish() gửi nốt sát thương rồi hiện kết quả
  },
  spawnFloat(nick, damage) {
    // Gắn vào khối .enemy (đi theo Boss), z-index CAO HƠN sprite Boss (CSS .fx-float) ⇒ số sát thương của đồng đội hiện PHÍA TRƯỚC Boss, rải trên thân Boss.
    const host = document.querySelector('#screen-game .enemy') || document.getElementById('stage'); if (!host) return;
    const f = el('div', 'fx-float'); f.append(el('b', '', `−${this.fmt(damage)}`), el('small', '', nick));
    f.style.left = `${22 + Math.random() * 56}%`; f.style.top = `${6 + Math.random() * 50}%`;   // rải trên thân Boss
    f.addEventListener('animationend', () => f.remove());
    setTimeout(() => f.remove(), 2000);
    host.append(f);
  },
  clearFx() { this.fxTimers.forEach(clearTimeout); this.fxTimers = []; this.fxPending = []; this.hold = 0; document.querySelectorAll('.fx-float').forEach(n => n.remove()); },
  // ----- KỸ NĂNG CUỐI: mỗi lần Boss mất thêm ULT_EVERY_PCT% HP tối đa → gây ULT_DAMAGE lên TẤT CẢ người chơi (xem CONFIG.RAID.ULT_*) -----
  // Số mốc đã qua: 0 (chưa mất đủ 25%), 1 (mất ≥25%), 2 (≥50%), 3 (≥75%); không có mốc cho 100% (Boss đã bị hạ).
  ultStage() {
    const step = this.R().ULT_EVERY_PCT / 100, max = Math.max(0, Math.round(1 / step) - 1);
    return Math.min(max, Math.floor((this.maxHp - this.remaining()) / (this.maxHp * step) + 1e-9));
  },
  // Gọi mỗi giây (onTick) — HP Boss lấy từ lần đồng bộ gần nhất (mỗi FLUSH_SEC) + sát thương của chính mình chưa gửi.
  checkUlt() {
    if (!this.running || this.ended || this.ultBusy) return;
    if (this.ultDone >= this.ultStage()) return;
    this.ultDone++;
    this.castUlt();
  },
  castUlt() {
    const A = Adventure, fight = A.combat, R = this.R(), def = this.boss.ultimate || {};
    const dmg = Math.max(0, Number(def.damage) || R.ULT_DAMAGE), name = def.name || 'Kỹ năng cuối';
    this.ultBusy = true;
    this.showUltBanner(`💥 ${this.boss.name} dùng ${name}! Toàn đội mất ${dmg} HP`);
    Stage.popup('mob', name, 'ultname');   // tên chiêu hiện ngay trên Boss
    const done = () => { this.ultBusy = false; };
    if (!fight || fight.finished) { done(); return; }
    Stage.fx(false, 0, 0, () => {
      try {
        if (!this.running || A.combat !== fight || fight.finished) return;
        A.note(`💥 ${this.boss.name} dùng ${name}: -${dmg} HP (gây sát thương lên TẤT CẢ người chơi).`);
        if (fight.downed) return;   // đang chờ hồi sinh: không nhận thêm sát thương
        fight.playerHp = Math.max(0, fight.playerHp - dmg);
        Stage.playerHp(fight.playerHp / fight.maxPlayerHp, fight.playerHp, fight.maxPlayerHp);
        Stage.popup('hero', `-${dmg}`, 'ult');
        if (fight.playerHp === 0) this.down(fight);
      } finally { setTimeout(done, 1200); }   // giãn cách nếu một lần đồng bộ vượt qua nhiều mốc cùng lúc
    });
  },
  showUltBanner(text) {
    const stage = document.getElementById('stage'); if (!stage) return;
    const n = el('div', 'raid-ult', text);
    n.setAttribute('role', 'alert');
    n.addEventListener('animationend', () => n.remove());
    setTimeout(() => n.remove(), 3000);   // dự phòng khi không có hoạt ảnh
    stage.append(n);
    stage.classList.add('is-ult'); setTimeout(() => stage.classList.remove('is-ult'), 700);
  },
  // Phản công: đếm ngược ở trình duyệt theo ANSWER_TIMEOUT_SEC của Boss (tab bị ẩn/throttle: bù lần bỏ lỡ, tối đa 5 lần).
  counterTick() {
    const A = Adventure, fight = A.combat, label = $('#raid-counter'), intervalMs = this.counterSec() * 1000;
    if (!fight || fight.finished) return;
    if (fight.downed) { this.nextCounterAt = Date.now() + intervalMs; label.textContent = '💀 Chờ hồi sinh…'; return; }
    let hits = 0;
    while (Date.now() >= this.nextCounterAt && hits < 5 && !fight.downed) {
      this.nextCounterAt += intervalMs; hits++;
      const hit = A.monsterHit(fight, false);
      Stage.fx(false, 0, 0, () => {
        if (!this.running || A.combat !== fight || fight.finished || fight.downed) return;
        Effects.showAttack(hit, 'mob', 'hero');
        A.applyMonsterHit(fight, hit);
        A.note(hit.blocked ? `${this.boss.name} phản công: Thánh thuẫn chặn hoàn toàn!` : `${this.boss.name} phản công: ${hit.crit ? 'CHÍ MẠNG! ' : ''}-${hit.damage} HP.`);
        if (fight.playerHp === 0) { this.down(fight); return; }
        A.applyThorns(fight);
        A.afterTurn(fight);
      });
    }
    if (Date.now() >= this.nextCounterAt) this.nextCounterAt = Date.now() + intervalMs;   // bỏ lỡ quá 5 lần: bỏ phần còn lại
    const left = Math.max(0, Math.ceil((this.nextCounterAt - Date.now()) / 1000));
    label.textContent = `⚔ Phản công sau ${left}s`;
    label.classList.toggle('is-low', left <= 5);
  },
  resolve(correct, sofar, total) {
    const A = Adventure, fight = A.combat;
    A.stopTimer();
    if (!fight || fight.finished) return true;
    if (!correct) {
      const hit = A.monsterHit(fight, false);
      const impact = Stage.fx(false, sofar, total, () => {
        if (!this.running || A.combat !== fight || fight.finished) return;
        Effects.showAttack(hit, 'mob', 'hero');
        A.applyMonsterHit(fight, hit);
        const action = A.afterMonsterHit(fight, hit, 'trả lời sai');
        if (action === true) { A.quizCtl.end({ playerDefeated: true }); return; }
        if (fight.playerHp > 0) { A.applyThorns(fight); A.afterTurn(fight); }
      });
      if (fight.playerHp <= hit.damage) {
        const reviveMs = this.R().REVIVE_SEC * 1000;
        return impact.then(() => new Promise(resolve => setTimeout(resolve, reviveMs)));
      }
      return impact;
    }
    const atk = Effects.attack(fight, A.monsterStat('DEF'), this.remaining(), A.monster), crit = atk.crit;
    const damage = Math.max(1, Math.round(atk.damage * this.damageMult()));   // thiếu người → tăng sát thương
    this.inflight = damage;   // đòn đang bay: nếu Boss bị hạ lúc này thì onDefeatSignal gom vào lượt gửi cuối
    const impact = Stage.fx(true, sofar, total, () => {
      this.inflight = 0;
      if (!this.running || A.combat !== fight || fight.finished) return;
      const applied = Math.min(damage, this.remaining());
      this.pending += applied; fight.damageDealt += applied;
      Effects.showAttack(atk, 'hero', 'mob');
      A.note(`${crit ? 'CHÍ MẠNG! ' : ''}Bạn gây ${applied} sát thương${Effects.describe(atk)}.`);
      const stolen = Effects.lifesteal(fight, applied);
      if (stolen > 0) A.note(`Đoạt huyết: hồi ${stolen} HP.`);
      A.afterTurn(fight);
      this.drawHp();
      if (this.remaining() <= 0) { Stage.defeat(); this.end('boss'); }
    });
    return impact;
  },
  // Gai góc (Adventure.applyThorns gọi khi đang ở Raid): cộng vào sát thương Boss như một đòn đánh.
  thorns(fight, t) {
    if (!this.running || fight.finished || fight.downed) return 0;
    const applied = Math.min(t, this.remaining());
    if (applied <= 0) return 0;
    this.pending += applied; fight.damageDealt += applied;
    Adventure.note(`Gai góc phản ${applied} sát thương.`);
    Stage.popup('hero', 'Gai góc', 'thorns');
    this.drawHp();
    if (this.remaining() <= 0) { Stage.defeat(); this.end('boss'); }
    return applied;
  },
  // Người chơi hết HP: không kết thúc, hồi sinh sau REVIVE_SEC giây (Plan 5.2).
  down(fight) {
    fight.downed = true;
    Stage.playerDefeat();
    const ms = this.R().REVIVE_SEC * 1000;
    Adventure.note(`Bạn bị hạ gục! Hồi sinh sau ${this.R().REVIVE_SEC} giây.`);
    clearTimeout(this.reviveTimer);
    this.reviveTimer = setTimeout(() => {
      if (!this.running || fight.finished) return;
      fight.downed = false; fight.playerHp = fight.maxPlayerHp; this.nextCounterAt = Date.now() + this.counterSec() * 1000;
      document.getElementById('hero').classList.remove('dead');
      Stage.playerHp(1, fight.maxPlayerHp, fight.maxPlayerHp);
    }, ms);
    return ms;
  },

  // ----- gửi sát thương (V6.11: 1 GHI + 1 ĐỌC mỗi chu kỳ) -----
  gapMs() { const R = this.R(); return ((this.fast ? R.END_MIN_GAP_SEC : R.MIN_FLUSH_GAP_SEC) + 2) * 1000; },   // +2s dự phòng lệch giờ so với Rules
  beaten() { return Boolean(this.defeatedMs) || this.bossDamage >= this.maxHp; },
  // Trần client tự cắt theo cùng công thức Rules (maxDmg): MAX_DPS × giây từ lần gửi trước + DMG_SLACK (có biên an toàn 5%/20%).
  sendCap() { const R = this.R(); return Math.min(R.MAX_FLUSH_DAMAGE, Math.floor((Date.now() - this.lastFlushMs) * 0.95 * R.MAX_DPS / 1000 + R.DMG_SLACK * 0.8)); },
  async flush() {
    if (this.flushing || !this.bossRef) return;
    this.flushing = true; this.lastTryMs = Date.now();
    try {
      const d = this.pending, R = this.R(), FV = firebase.firestore.FieldValue, before = this.bossDamage;
      let send = 0;
      const beaten = this.beaten() || this.secondsLeft() <= -2;   // Boss đã gục hoặc đã hết giờ → đây là lượt CUỐI (f = true), được miễn khoảng cách tối thiểu
      const finalBlow = d > 0 && !beaten && this.bossDamage + d >= this.maxHp;   // lần gửi HẠ Boss cũng được miễn (Rules)
      const gapOk = beaten || finalBlow || Date.now() - this.lastFlushMs >= this.gapMs();
      if (d > 0 && !this.finalSent && gapOk && this.secondsLeft() > -(R.SEND_GRACE_SEC - 2)) {
        send = Math.min(d, this.sendCap());
        if (send > 0) {
          const k = 'P.' + Player.uid, upd = { Damage: FV.increment(send), [k + '.d']: FV.increment(send), [k + '.t']: FV.serverTimestamp() };
          if (beaten) upd[k + '.f'] = true;
          await this.bossRef.update(upd);   // MỘT lần ghi: Boss + phần của mình
          this.pending -= send; this.myTotal += send; this.lastFlushMs = Date.now();
          if (beaten) { this.finalSent = true; this.pending = 0; }   // lượt cuối đã gửi; Rules không nhận thêm
        }
      }
      if (!this.finalSent || this.running) {
        const snap = await this.bossRef.get();   // 1 lượt đọc: HP Boss + bảng P
        if (snap.exists) {
          const bd = snap.data();
          this.bossDamage = Number(bd.Damage) || 0;
          this.players = Number(bd.Players) || this.players;   // số người hiện tại (tính bonus ít người)
          this.setP(bd.P);
          if (bd.DefeatedAt) this.defeatedMs = this.tsMs(bd.DefeatedAt);
        }
      }
      this.samples.push({ t: Date.now(), d: this.bossDamage }); if (this.samples.length > 3) this.samples.shift();
      this.updateFast();
      if (this.bossDamage >= this.maxHp && !this.defeatedMs && !this.defeatTried) { this.defeatTried = true; await this.markDefeated(); }
      const others = this.bossDamage - before - send;   // sát thương của người khác trong chu kỳ vừa rồi
      if (others > 0 && this.running && !this.beaten()) this.playOthers(others);
      if (this.running) { this.drawHp(); if (this.remaining() <= 0) this.end('boss'); }
    } catch (e) {
      console.warn('Raid flush failed:', e);   // giữ nguyên this.pending, thử lại ở chu kỳ sau
    } finally { this.flushing = false; }
  },
  // Gửi nốt sát thương còn lại (rời trận hoặc hết trận). Boss đã bị hạ → gửi NGAY (lượt cuối); chưa thì chờ đủ khoảng cách tối thiểu.
  drainPending() {
    if (this.drain) return this.drain;
    this.drain = (async () => {
      for (let tries = 0; tries < 4 && this.pending > 0 && !this.finalSent; tries++) {
        const left = this.secondsLeft();
        if (!this.beaten() && left <= 1 && left > -2) await this.sleep((left + 2.2) * 1000);   // vừa hết giờ: đợi máy chủ cũng tính là hết giờ rồi gửi ngay
        const instant = this.beaten() || this.secondsLeft() <= -2 || this.bossDamage + Math.min(this.pending, this.R().MAX_FLUSH_DAMAGE) >= this.maxHp;
        const wait = instant ? 0 : this.lastFlushMs + this.gapMs() - Date.now();
        if (wait > 0) await this.sleep(wait);
        if (this.secondsLeft() < -(this.R().SEND_GRACE_SEC - 2)) break;   // quá giờ gia hạn: Rules sẽ từ chối
        while (this.flushing) await this.sleep(200);
        await this.flush();
      }
    })().finally(() => { this.drain = null; });
    return this.drain;
  },

  // Ghi mốc Boss bị hạ + tín hiệu signals/defeat trong 1 batch (máy chủ ghi giờ); chỉ người ghi được trước thì thành công, người khác bị Rules từ chối (bỏ qua).
  async markDefeated() {
    try {
      const FV = firebase.firestore.FieldValue, batch = FirebaseService.db.batch();
      batch.update(this.bossRef, { DefeatedAt: FV.serverTimestamp() });
      batch.set(this.bossRef.collection('signals').doc('defeat'), { At: FV.serverTimestamp(), Nick: Player.data.nick });   // V6.9: báo cho các máy khác (onSnapshot)
      await batch.commit();
      this.defeatedMs = Date.now();
    } catch (e) { /* người khác đã ghi hoặc chưa đủ điều kiện */ }
  },

  // ----- kết thúc / rời trận -----
  end(reason) {
    if (this.ended || !this.running) return;
    this.ended = true;
    if (Adventure.quizCtl) Adventure.quizCtl.end({ raidOver: reason });
  },
  stopLocal() {
    this.running = false; this.waiting = false; clearInterval(this.tick); this.tick = null; clearInterval(this.lobbyTimer); this.lobbyTimer = null;
    clearTimeout(this.reviveTimer); this.reviveTimer = null; this.clearFx();
    if (this.unsubSignal) { try { this.unsubSignal(); } catch (e) { /* bỏ qua */ } this.unsubSignal = null; }
    if (this.hpRaf) { cancelAnimationFrame(this.hpRaf); this.hpRaf = 0; if (this.hpView !== null && this.maxHp) { this.hpView = this.hpTarget; this.paintHp(); } }
    const bar = document.querySelector('#mobhp i'); if (bar) bar.style.transition = '';
    $('#raid-bar').hidden = true; $('#raid-top').hidden = true;
    Adventure.stopTimer(); Adventure.active = false; Adventure.guard.uncover();
    if (Adventure.combat) Adventure.combat.finished = true;
  },
  leave() {   // người chơi bấm "Về bản đồ": sát thương đã gây vẫn được gửi ngầm
    clearInterval(this.nextTimer); this.nextTimer = null;
    this.stopLocal(); this.ended = true; Adventure.raid = null;
    if (this.pending > 0) this.drainPending();
    this.scheduleSettle(this.startMs + this.R().BOSS_MIN * 60000 + this.A().SETTLE_SEC * 1000 - Date.now());
  },
  async finish(res, box) {
    this.stopLocal();
    const R = this.R(), manual = this.slot === 1, dead = this.remaining() <= 0 || res.raidOver === 'boss', endedAt = Date.now();
    const ref = this.bossRef, raidId = this.raidId;
    const div = el('div', 'result'), status = el('p', 'save-status', 'Đang gửi sát thương…'), list = el('div', 'raid-top-list'), next = el('p', '');
    const score = el('div', 'score', `${this.fmt(this.myTotal + this.pending)} sát thương`), rewardNote = el('p', 'raid-reward');
    const back = el('button', 'btn ghost', 'Về bản đồ');
    back.onclick = () => { clearInterval(this.nextTimer); Adventure.raid = null; renderLevels(); };
    div.append(el('h1', '', dead ? `${this.bossTitle()} ĐÃ BỊ HẠ!` : `${this.bossTitle()} THẤT BẠI`), score,
      el('p', '', (dead ? 'Cả khối đã hạ Boss: ' : 'Boss chưa bị hạ khi hết giờ: ') + `top ${R.TOP} sát thương nhận thưởng` +
        (dead ? '' : ` ${Math.round(this.A().FAIL_RATE * 100)}%`) + '; Vàng và Đá quý được gửi tự động khi bảng đã chốt.' +
        (manual ? ' Giáo viên chốt thưởng thì bạn được nhận thêm.' : '')),
      status, rewardNote, list, next, back);
    box.replaceChildren(div);
    this.showNext(next);
    const drain = this.drainPending().then(async () => { if (this.raidId === raidId && this.bossDamage >= this.maxHp && !this.defeatedMs) await this.markDefeated(); })
      .catch(e => console.warn('Raid drain failed:', e));
    try {
      // Chờ cả khối gửi nốt sát thương rồi mới đọc bảng (tránh nhầm hạng).
      status.textContent = 'Đang tổng hợp bảng xếp hạng của cả khối, vui lòng chờ…';
      let readyAt = (dead ? (this.defeatedMs || endedAt) : Math.max(endedAt, this.startMs + R.BOSS_MIN * 60000)) + this.A().SETTLE_SEC * 1000;
      let snap;
      for (;;) {
        await this.sleep(Math.max(0, readyAt - Date.now()));
        if (!div.isConnected) return;   // đã rời màn kết quả: scheduleSettle vẫn trả thưởng ngầm
        snap = await ref.get();
        if (!snap.exists) throw new Error('Không tìm thấy trận Boss.');
        const server = this.settleAt(snap.data());   // theo mốc của máy chủ (máy chưa biết DefeatedAt)
        if (server <= Date.now() || server <= readyAt) break;
        readyAt = server;
      }
      const bd = snap.data();
      this.bossDamage = Number(bd.Damage) || this.bossDamage; this.setP(bd.P);
      const mine = Number(bd.P && bd.P[Player.uid] && bd.P[Player.uid].d) || 0;
      score.textContent = `${this.fmt(mine)} sát thương`;
      this.renderTop(list, this.topRows());
      status.textContent = 'Bảng xếp hạng đã chốt.';
      {
        const rank = this.rankOf(bd.P || {}, Player.uid), reward = this.rewardOf(rank, Number(bd.Damage) >= Number(bd.MaxHP));
        rewardNote.textContent = reward ? `Hạng ${rank}: +${this.fmt(reward.gold)} Vàng, +${reward.crystals} Đá quý (gửi tự động).` : 'Bạn không nằm trong top nhận thưởng lần này.';
      }
    } catch (e) {
      status.textContent = 'Không tải được bảng top ' + R.TOP + ': ' + (e.message || 'lỗi không rõ');
    }
    await drain;
  },
  // Hết đợt: Boss tự động chỉ báo thời gian chờ (không đếm ngược); Boss giáo viên mở thì chờ đợt mới.
  showNext(note) {
    clearInterval(this.nextTimer); this.sessAt = 0;
    note.textContent = this.slot === 2 ? `Boss mới sẽ xuất hiện sau ${this.A().COOLDOWN_MIN} phút.` : 'Đợt Boss Raid này đã kết thúc. Hãy chờ giáo viên mở đợt mới!';
    this.scheduleSettle(this.A().SETTLE_SEC * 1000 + 1000);
  },

  // ----- Top 20 sát thương (V6.11): lấy từ trường P của tài liệu Boss; refreshBoss = 1 lượt đọc. Trong trận bảng bị che (xem start()). -----
  async refreshBoss() {
    const snap = await this.bossRef.get();
    if (!snap.exists) return;
    const bd = snap.data();
    this.bossDamage = Number(bd.Damage) || this.bossDamage; this.setP(bd.P);
    if (bd.DefeatedAt) this.defeatedMs = this.tsMs(bd.DefeatedAt);
  },
  renderTop(box, rows) {
    const medals = ['🥇', '🥈', '🥉'], out = [];
    const mine = this.myTotal + this.pending;
    if (!rows.length) out.push(el('p', 'rank-empty', 'Chưa có ai trong bảng.'));
    rows.forEach((r, i) => {
      const pos = 1 + rows.filter(o => o.damage > r.damage).length;   // cùng sát thương = cùng hạng (khớp mức thưởng)
      const me = r.id === Player.uid, row = el('div', 'rank-row' + (me ? ' is-me' : '') + (pos <= 3 ? ' is-top' : ''));
      row.append(el('span', 'rank-pos', medals[pos - 1] || String(pos)), el('span', 'rank-name', `${r.nick}${me ? ' (bạn)' : ''}`),
        el('span', 'rank-score', `${this.fmt(me ? Math.max(mine, r.damage) : r.damage)} sát thương`));
      out.push(row);
    });
    if (!rows.some(r => r.id === Player.uid)) out.push(el('p', 'rank-empty', `Bạn đang ngoài top ${this.R().TOP} (chỉ top ${this.R().TOP} được xếp hạng) — sát thương của bạn: ${this.fmt(mine)}.`));
    box.replaceChildren(...out);
  },
  bindBar() {
    if (this.barBound) return;
    this.barBound = true;
    $('#raid-top-btn').onclick = () => {   // chỉ dùng được khi CONFIG.RAID.SHOW_TOP_IN_BATTLE = true; không tốn lượt đọc (dùng P của lần đọc gần nhất)
      const panel = $('#raid-top');
      if (!panel.hidden) { panel.hidden = true; return; }
      panel.hidden = false; this.renderTop(panel, this.topRows());
    };
  }
};
