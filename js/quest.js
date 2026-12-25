// NHIỆM VỤ (V6.13) — nút ở góc trên-trái bản đồ, cạnh ô "+666 💎". Icon: assets/ui/quest.png.
// LUẬT (CONFIG.QUEST trong js/config.js; mục [RULES] khớp firestore.rules → validRun/validQuestStart/validQuestClaim):
//  - Nhiệm vụ = vượt MỘT ải chỉ định (random trong các ải đã mở của khối, kể cả ải đã vượt) x lần, x = 1..5 (tỉ lệ 20-30-30-10-10).
//    Thưởng = 300 + 100 × (x² − x) Gold + x Crystal + 1000 + 500 × (x² − x) EXP (V7). "Vượt ải" = hạ quái và trả lời đúng ≥ 85% (Player.finishRun).
//  - ROLL LẠI: tối đa 5 lần mỗi nhiệm vụ, xử lý TRÊN TRÌNH DUYỆT (localStorage theo UID: số lần đã roll + nhiệm vụ đang đề xuất, tải lại trang không roll lại miễn phí).
//    Đã NHẬN nhiệm vụ thì không roll được. Nhận thưởng xong thì số lần roll được làm mới (5). Không giới hạn số nhiệm vụ nhận.
//  - LƯU TRỮ (hồ sơ học sinh, trường Quest = { s: id ải, x: số lần, d: đã vượt }): nhận nhiệm vụ = 1 GHI; tiến trình d + 1 được GỘP vào lần ghi thưởng ải sẵn có
//    (0 ghi thêm); nhận thưởng = 1 GHI (xóa Quest, cộng Gold/Crystal). Nhiệm vụ đang làm được giữ lại cho tới khi hoàn thành.
const Quest = {
  busy: false,
  C() { return CONFIG.QUEST; },
  k(name) { return `rpg.quest.${name}.${Player.uid}`; },
  load(name, fb) { try { const v = localStorage.getItem(this.k(name)); return v == null ? fb : JSON.parse(v); } catch (e) { return fb; } },
  save(name, v) { try { localStorage.setItem(this.k(name), JSON.stringify(v)); } catch (e) { /* bỏ qua */ } },
  drop(name) { try { localStorage.removeItem(this.k(name)); } catch (e) { /* bỏ qua */ } },
  reward(x) { const C = this.C(); return { gold: C.GOLD_BASE + C.GOLD_STEP * (x * x - x), crystals: C.CRYSTAL_PER_X * x, exp: C.EXP_BASE + C.EXP_STEP * (x * x - x) }; },
  active() { const q = Player.data && Player.data.quest; return q || null; },
  rollsLeft() { return Math.max(0, this.C().MAX_ROLLS - (Number(this.load('used', 0)) || 0)); },
  stages() {
    const w = WorldMap.world;
    return w ? w.stages.filter(s => WorldMap.hasQuestions(s) && WorldMap.state(s) !== 'locked') : [];
  },
  stageOf(id) { const w = WorldMap.world; return w ? w.stages.find(s => s.id === id) || null : null; },
  stageLabel(id) { const s = this.stageOf(id); return s ? `Ải ${s.index} · ${s.name}` : String(id); },
  pickX() {
    const W = this.C().X_WEIGHTS, total = W.reduce((a, b) => a + b, 0);
    let r = Math.random() * total;
    for (let i = 0; i < W.length; i++) { r -= W[i]; if (r < 0) return i + 1; }
    return W.length;
  },
  newOffer() {
    const list = this.stages();
    if (!list.length) return null;
    return { s: list[Math.floor(Math.random() * list.length)].id, x: this.pickX() };
  },
  // Đề xuất đang xem (lưu ở máy). Hết hợp lệ (ải không còn trong danh sách mở) thì tạo mới KHÔNG tính lượt roll.
  offer() {
    let o = this.load('offer', null);
    if (!o || !this.stages().some(s => s.id === o.s) || !(o.x >= 1 && o.x <= 5)) { o = this.newOffer(); if (o) this.save('offer', o); }
    return o;
  },
  refreshButton() {
    const b = document.getElementById('map-quest-badge'); if (!b) return;
    const q = this.active();
    b.textContent = q ? `${q.d}/${q.x}` : '';
    b.hidden = !q;
  },
  open() {
    if (document.getElementById('quest-card') || !Player.data) return;
    const back = el('div', 'sheet-backdrop'), card = el('div', 'sheet-card quest-card');
    back.id = 'quest-card'; card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true');
    back.append(card); document.body.append(back);
    back.onclick = e => { if (e.target === back) back.remove(); };
    this.card = card; this.back = back;
    this.render();
  },
  render(msg) {
    const card = this.card; if (!card || !card.isConnected) return;
    const q = this.active(), C = this.C();
    const status = el('p', 'auth-status', msg || ''); status.setAttribute('role', 'status');
    const close = el('button', 'btn ghost', 'Đóng'); close.type = 'button'; close.onclick = () => this.back.remove();
    const head = el('div', 'quest-head'), icon = new Image(); icon.src = 'assets/ui/quest.png'; icon.alt = ''; icon.className = 'quest-ico';
    head.append(icon, el('b', 'quest-title', 'Nhiệm vụ'));
    const rewardRow = x => {
      const r = this.reward(x), row = el('div', 'reward-list');
      [['assets/ui/gold.png', `+${r.gold.toLocaleString('vi-VN')} Gold`], ['assets/ui/crystal.png', `+${r.crystals} Crystal`], [null, `+${r.exp.toLocaleString('vi-VN')} EXP`]].forEach(([src, text]) => {
        const c = el('span', 'reward-chip');
        if (src) { const i = new Image(); i.src = src; i.alt = ''; i.className = 'reward-ico'; c.append(i); } else c.append(el('b', 'reward-exp-ico', 'XP'));
        c.append(el('b', '', text)); row.append(c);
      });
      return row;
    };
    if (q) {
      const done = q.d >= q.x, bar = el('div', 'quest-bar'), fill = el('i'); fill.style.width = `${Math.min(100, Math.round(q.d / q.x * 100))}%`; bar.append(fill);
      const claim = el('button', 'btn', done ? 'Nhận thưởng' : `Chưa xong (${q.d}/${q.x})`); claim.type = 'button'; claim.disabled = !done || this.busy;
      claim.onclick = () => this.claim();
      card.replaceChildren(head, el('p', 'sheet-sub', `Vượt ${this.stageLabel(q.s)} ${q.x} lần (trả lời đúng từ ${Math.round(C.MIN_RATIO * 100)}% trở lên, hạ được quái).`),
        bar, el('p', 'quest-count', `Tiến trình: ${q.d}/${q.x}`), rewardRow(q.x), claim, close, status);
    } else {
      const o = this.offer();
      if (!o) { card.replaceChildren(head, el('p', 'sheet-sub', 'Chưa có ải nào để làm nhiệm vụ.'), close); return; }
      const left = this.rollsLeft();
      const roll = el('button', 'btn ghost', `Roll lại (còn ${left})`); roll.type = 'button'; roll.disabled = left <= 0 || this.busy;
      roll.onclick = () => this.roll();
      const accept = el('button', 'btn', 'Nhận nhiệm vụ'); accept.type = 'button'; accept.disabled = this.busy;
      accept.onclick = () => this.accept();
      card.replaceChildren(head, el('p', 'sheet-sub', `Vượt ${this.stageLabel(o.s)} ${o.x} lần (trả lời đúng từ ${Math.round(C.MIN_RATIO * 100)}% trở lên, hạ được quái). Ải đã vượt rồi vẫn tính.`),
        rewardRow(o.x), el('p', 'quest-note', 'Đã nhận nhiệm vụ thì không roll lại được. Nhận thưởng xong sẽ được roll lại đủ lượt.'), roll, accept, close, status);
    }
  },
  roll() {
    if (this.busy || this.active() || this.rollsLeft() <= 0) return;
    const o = this.newOffer(); if (!o) return;
    this.save('used', (Number(this.load('used', 0)) || 0) + 1); this.save('offer', o);
    this.render();
  },
  async accept() {
    const o = this.offer(); if (this.busy || this.active() || !o) return;
    this.busy = true; this.render('Đang nhận nhiệm vụ…');
    try {
      await Player.tx(cur => {
        if (cur.Quest && typeof cur.Quest.s === 'string') throw new Error('Bạn đang có một nhiệm vụ chưa hoàn thành.');
        return { fields: { Quest: { s: o.s, x: o.x, d: 0 } } };   // 1 GHI
      });
      this.drop('offer'); this.busy = false; this.refreshButton(); this.render('Đã nhận nhiệm vụ! Hãy vào ải để làm.');
    } catch (e) { this.busy = false; this.render(e.message || 'Không nhận được nhiệm vụ.'); }
  },
  async claim() {
    const q = this.active(); if (this.busy || !q || q.d < q.x) return;
    this.busy = true; this.render('Đang nhận thưởng…');
    try {
      const r = this.reward(q.x);
      let levelUp = 0;
      await Player.tx(cur => {
        const c = cur.Quest;
        if (!c || typeof c.s !== 'string' || !(c.d >= c.x)) throw new Error('Nhiệm vụ chưa hoàn thành.');
        const rr = this.reward(c.x), G = CONFIG.GAME;
        const exp = (cur.EXP || 0) + rr.exp, oldLv = Player.levelOf(cur.EXP || 0), newLv = Player.levelOf(exp);
        const ps = Math.floor(oldLv / G.LEVEL_CRYSTAL_STEP), cs = Math.floor(newLv / G.LEVEL_CRYSTAL_STEP);   // thưởng Crystal mốc cấp (khớp Rules levelBonusCrystals)
        const bonus = cs > ps ? G.LEVEL_CRYSTALS_PER_STEP * (cs * (cs + 1) - ps * (ps + 1)) / 2 : 0;
        levelUp = newLv > oldLv ? newLv : 0;
        const fields = { Golds: (cur.Golds || 0) + rr.gold, Crystals: (cur.Crystals || 0) + rr.crystals + bonus, EXP: exp, LV: newLv, Quest: firebase.firestore.FieldValue.delete() };
        const probe = Player.withDay(cur, { ...fields });
        if (probe.capped) throw new Error('Hôm nay bạn đã nhận đủ thưởng tối đa. Hãy nhận nhiệm vụ này vào ngày mai.');   // Rules đòi đúng công thức nên không cắt được
        Player.withDay(cur, fields);
        return { fields };   // 1 GHI
      });
      this.drop('offer'); this.save('used', 0);   // nhiệm vụ xong: làm mới lượt roll
      this.busy = false; this.refreshButton(); renderMapPlayerInfo();
      this.render(`Đã nhận +${r.gold.toLocaleString('vi-VN')} Gold, +${r.crystals} Crystal và +${r.exp.toLocaleString('vi-VN')} EXP!${levelUp ? ` LÊN CẤP ${levelUp}!` : ''}`);
    } catch (e) { this.busy = false; this.render(e.message || 'Không nhận được thưởng.'); }
  }
};
