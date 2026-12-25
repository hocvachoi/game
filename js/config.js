// Cấu hình chung. Mỗi file Excel = một ải (xem mục 4.3 đặc tả).
// Số câu hỏi/lượt và tỉ lệ đúng để vượt ải KHÔNG còn cấu hình ở đây (V3): làm hết mọi câu trong file Excel,
// vượt ải khi hạ ≥ 1 quái và đúng ≥ 70% (Plan mục 13.5; hằng số nằm trong games/adventure.js).
const CONFIG = {
  WORLDS: []
};

// stageCount = số file Stage_<i>.xlsx hiện có (tối đa 12). Ải chưa có file hiển thị khóa/"sắp có".
function makeWorld(n, grade, theme, description, stageCount) {
  const dir = 'World' + n, assetDir = dir.toLowerCase(), w = {
    id: `world${n}`, grade, folder: dir, name: '', theme, description,
    mapImage: `assets/maps/${assetDir}/selection_stage_map.jpg`,
    stages: [], dungeons: []
  };
  for (let k = 0; k < 12; k++) {
    const i = k + 1, has = i <= stageCount;
    w.stages.push({
      id: `g${grade}-stage-${String(i).padStart(2, '0')}`, kind: 'stage', index: i,
      key: `Stage_${i}`, name: `Ải ${i}`, x: 0, y: 0,
      file: has ? `questions/${dir}/Stage_${i}.xlsx` : null, placeholder: !has,
      background: `assets/maps/${assetDir}/stage_${i}.jpg`
    });
  }
  for (let k = 0; k < 2; k++) {
    const i = k + 1;
    w.dungeons.push({
      id: `g${grade}-dungeon-${i}`, kind: 'dungeon', index: i,
      key: `Dungeon_${i}`, name: `Hầm ngục ${i}`, x: 0, y: 0, after: 1,
      file: `questions/${dir}/Dungeon_${i}.xlsx`, placeholder: false,
      background: `assets/maps/${assetDir}/dungeon_${i}.jpg`
    });
  }
  return w;
}

// Khối 6→World1, 7→World2, 8→World3, 9→World4.
CONFIG.WORLDS.push(
  makeWorld(1, 6, 'dawn', 'Khám phá vương quốc cổ đại với thác nước, sa mạc và lâu đài dung nham.', 8),
  makeWorld(2, 7, 'kingdom', 'Băng qua thành quách xưa và những dãy núi huyền bí.', 12),
  makeWorld(3, 8, 'arcane', 'Du hành qua đảo bay, thư viện cổ và những phế tích phép thuật.', 10),
  makeWorld(4, 9, 'frontier', 'Vùng đất mới đang chờ bạn khám phá.', 9)
);
CONFIG.worldsLoaded = false;
CONFIG.worldsPromise = null;
CONFIG.loadWorlds = function () {
  if (this.worldsLoaded) return Promise.resolve();
  if (!this.worldsPromise) {
    this.worldsPromise = Promise.all(this.WORLDS.map(async world => {
      const response = await fetch(`assets/maps/${world.folder.toLowerCase()}/world.json`);
      if (!response.ok) throw new Error(`Không tải được cấu hình ${world.folder}/world.json (${response.status}).`);
      const data = await response.json();
      const validNodes = nodes => Array.isArray(nodes) && nodes.every(node =>
        node && Number.isFinite(node.x) && node.x >= 0 && node.x <= 100
        && Number.isFinite(node.y) && node.y >= 0 && node.y <= 100);
      const validRewards = rewards => rewards && typeof rewards === 'object'
        && Number.isFinite(rewards.EXP) && rewards.EXP >= 0
        && Number.isFinite(rewards.GOLD) && rewards.GOLD >= 0
        && Array.isArray(rewards.drops)
        && rewards.drops.every(drop => drop && typeof drop.itemId === 'string'
          && Number.isFinite(drop.chance) && drop.chance >= 0 && drop.chance <= 1);
      // Số ải của map = số phần tử stage_nodes (tối đa 12, khớp số nút đã vẽ trên Selection_Stage_Map.jpg).
      const stageTotal = Array.isArray(data && data.stage_nodes) ? data.stage_nodes.length : 0;
      if (!data || data.id !== world.id || typeof data.name !== 'string' || !data.name.trim()
        || !validNodes(data.stage_nodes) || stageTotal < 1 || stageTotal > world.stages.length
        || !validNodes(data.dungeon_nodes) || data.dungeon_nodes.length !== world.dungeons.length
        || !Array.isArray(data.stage_rewards) || data.stage_rewards.length < stageTotal
        || !data.stage_rewards.every(validRewards)
        || !Array.isArray(data.dungeon_rewards) || data.dungeon_rewards.length !== world.dungeons.length
        || !data.dungeon_rewards.every(validRewards)
        || !data.dungeon_nodes.every(node => Number.isInteger(node.after) && node.after >= 1 && node.after <= stageTotal)
        || (data.dungeon_monsters !== undefined && !(Array.isArray(data.dungeon_monsters)
          && data.dungeon_monsters.length === world.dungeons.length
          && data.dungeon_monsters.every(pool => Array.isArray(pool) && pool.length > 0
            && pool.every(key => typeof key === 'string' && /^[A-Za-z0-9_-]+$/.test(key)))))) {
        throw new Error(`Cấu hình bản đồ ${world.folder}/world.json không hợp lệ.`);
      }
      world.name = data.name.trim();
      world.stages = world.stages.slice(0, stageTotal);   // bỏ các ải không có nút trên bản đồ
      world.stageNodes = data.stage_nodes;
      world.notices = Array.isArray(data.stage_notices) ? data.stage_notices.map(t => (typeof t === 'string' ? t.trim().slice(0, 80) : '')) : [];
      world.dungeonNodes = data.dungeon_nodes;
      // Tên ải/hầm ngục tùy chỉnh (tùy chọn): world.json "stage_names" / "dungeon_names" — mảng chuỗi theo thứ tự ải; để trống "" hoặc bỏ qua thì dùng "Ải N".
      const customName = (list, index) => (Array.isArray(list) && typeof list[index] === 'string' ? list[index].trim().slice(0, 40) : '');
      world.stages.forEach((stage, index) => {
        Object.assign(stage, data.stage_nodes[index], { reward: data.stage_rewards[index] });
        if (typeof Drops !== 'undefined') Drops.validate(stage.reward, `${world.id} Ải ${index + 1}`);   // cảnh báo dữ liệu rớt vật phẩm ở Console
        stage.title = customName(data.stage_names, index);
        if (stage.title) stage.name = stage.title;
      });
      world.dungeons.forEach((dungeon, index) => {
        // monsters: mảng key quái vật có thể xuất hiện trong dungeon (assets/monsters/<key>/<key>.json)
        dungeon.title = customName(data.dungeon_names, index);
        if (typeof Drops !== 'undefined') Drops.validate(data.dungeon_rewards[index], `${world.id} Hầm ngục ${index + 1}`);
        if (dungeon.title) dungeon.name = dungeon.title;
        Object.assign(dungeon, data.dungeon_nodes[index], {
          reward: data.dungeon_rewards[index],
          monsters: data.dungeon_monsters ? data.dungeon_monsters[index] : []
        });
      });
    })).then(() => { this.worldsLoaded = true; }).catch(error => {
      this.worldsPromise = null;
      throw error;
    });
  }
  return this.worldsPromise;
};

// Nhân vật (OOP): lớp ở js/characters/*.js, danh sách và bộ nạp JSON ở js/characters/roster.js.

// ===== Quy tắc game (Plan mục 13.4–13.5). Các hằng số có ghi "[RULES]" phải khớp với firestore.rules. =====
CONFIG.GAME = {
  // Lên cấp (Plan 13.4): lv1 cần 100 EXP, mỗi cấp sau cần thêm 50 (lv1:100, lv2:150, lv3:200...).
  // EXP cần để ĐẠT cấp L = 25*(L-1)*(L+2).      [RULES] XP_BASE=100, XP_STEP=50
  XP_BASE: 100, XP_STEP: 50,
  LEVEL_CRYSTAL_STEP: 100,
  LEVEL_CRYSTALS_PER_STEP: 50,
  // Mốc thứ N (cấp N × 100) thưởng N × 50 Crystal.
  STAGE_LEVEL_STEP: 5,      // ải i yêu cầu cấp 1 + 5*(i-1) (ải 1: cấp 1, ải 2: cấp 6...). Đặt 0 để tắt.
  // Giá trị MẶC ĐỊNH (Plan 13.4: 20s). Mỗi quái vật quy định riêng bằng "ANSWER_TIMEOUT_SEC" trong <monster_key>.json
  // (xem như tốc độ tấn công: sau ngần ấy giây chưa trả lời thì quái đánh, lặp lại mỗi chu kỳ). Quái không khai báo thì dùng số này.
  ANSWER_TIMEOUT_SEC: 20,
  // HẦM NGỤC THEO TẦNG (vô hạn): mỗi tầng 1 quái; hạ quái = vượt tầng, lên tầng kế (HP người chơi giữ nguyên).
  // Phẩm chất quái theo tầng, MỖI HẦM NGỤC MỘT BẢNG RIÊNG (khóa = số hầm ngục 1/2); phẩm chất = trường "type" trong <monster_key>.json (không phân biệt hoa/thường).
  // Thiếu quái đúng phẩm chất trong pool của hầm ngục thì lấy phẩm chất gần nhất (nếu ngang khoảng cách, ưu tiên cao hơn).
  // Vào lại hầm ngục: đã vượt tầng N thì bắt đầu từ tầng N - REENTRY_BACK (tối thiểu 1). Kỷ lục tầng cao nhất vẫn giữ nguyên.
  DUNGEON: {
    ORDER: ['normal', 'uncommon', 'rare', 'epic', 'legendary'],
    TIERS: {
      1: [{ to: 20, type: 'normal' }, { to: 50, type: 'uncommon' }, { to: Infinity, type: 'rare' }],
      2: [{ to: 20, type: 'rare' }, { to: 50, type: 'epic' }, { to: Infinity, type: 'legendary' }]
    },
    REENTRY_BACK: 5,
    // v5.7 — CÂN BẰNG THEO TẦNG: mỗi STEP tầng quái tăng SCALE_PER_STEP của giá trị GỐC (cộng thẳng, không nhân dồn) cho HP/ATK/DEF (không CRIT);
    // tỉ lệ rơi vật phẩm tăng cùng hệ số (2% → 2,2% ở tầng 11–20, 2,4% ở 21–30…; tổng mỗi quái = chance lớn nhất trong danh sách, KHÔNG cộng các món). Tầng 1–10 ×1,0; 11–20 ×1,1; 21–30 ×1,2 …
    STEP: 10,
    SCALE_PER_STEP: 0.10,
    // Thưởng Gold/EXP cuối lượt tăng thêm (cộng vào hệ số thưởng): đạt tầng XY → +X0% (tầng 37 → +30%, tầng 9 → +0%). Crystal không nhân.
    REWARD_PER_TENS: 0.10,
    // ĐIÊN LOẠN (Madness, chỉ hầm ngục): HP/ATK/DEF ×MULT, CRIT +CRIT_BONUS (cộng SAU cân bằng theo tầng). 100% ở tầng bội số của EVERY, CHANCE ở các tầng khác.
    // Hạ quái Điên loạn nhận CRYSTALS Crystal (Crystal hầm ngục CHỈ đến từ Điên loạn). Sprite riêng: <key>_madness_idle.png / <key>_madness_animation.png.
    MADNESS: { EVERY: 10, CHANCE: 0.10, MULT: 1.5, CRIT_BONUS: 10, CRYSTALS: 1, NAME_PREFIX: 'Điên loạn · ' },
    MAX_CRYSTALS_PER_RUN: 30,   // [RULES] trần Crystal mỗi lượt lưu
    MAX_FLOOR: 100000,   // [RULES] trần tầng ghi trong bảng xếp hạng (Dung1Floor / Dung2Floor)
    MAX_FLOORS_PER_RUN: 300   // [RULES] một lượt chơi tăng kỷ lục tối đa bấy nhiêu tầng
  },
  // Công cụ trong lượt (Phiêu lưu: tối đa PER_STAGE lần MỖI loại mỗi lượt; Hầm ngục: không giới hạn): Gợi ý 1 đáp án / Hồi HEAL_PCT% HP, mỗi lần COST Crystal, mỗi câu hỏi 1 lần mỗi loại.
  // Crystal đã dùng lưu localStorage ngay (Player.addSpend) và trừ trên Firestore khi kết thúc lượt (runSave) hoặc khi đăng nhập lại (Player.flushSpend).
  TOOLS: { PER_STAGE: 3, COST: 1, HEAL_PCT: 10 },
  // THƯỞNG ĐỌC CỐT TRUYỆN (mỗi hộp thoại nhận 1 LẦN suốt đời; phải đọc tới câu cuối, bấm "Bỏ qua" thì không nhận). Số Gold của ải N = gốc × (1 + (N-1) × STAGE_STEP):
  // STAGE_STEP 1 = mỗi ải cộng thêm 100% gốc (ải 1: ×1, ải 2: ×2, ải 3: ×3…, cộng dồn tuyến tính, KHÔNG nhân lũy tiến). Gộp vào lượt lưu có sẵn nên không tốn thêm đọc/ghi.
  STORY: { GOLD: { start: 100, end: 50 }, STAGE_STEP: 1 },
  WRONG_WAIT_MS: 5000,   // trả lời SAI: chờ bấy lâu (đáp án đúng được tô nổi bật) mới được sang câu mới; mọi chế độ
  KILL_GAP_MS: 1000,   // quái bị hạ mất bấy lâu mới hồi sinh/quái mới xuất hiện (Phiêu lưu/Hầm ngục); câu hỏi kế tiếp hiện NGAY, không chờ
  KILL_BONUS: { stage: 0.5 },   // stage: cộng dồn thẳng 50% mỗi quái bị hạ
  MIN_LOSE_FACTOR: 0.0,    // thua: thưởng = % sát thương gây cho quái, tối thiểu 10%
  REWARD: {
    repeatFactor: 1,        // Plan không giảm thưởng khi chơi lại; chỉnh <1 nếu muốn chống farm
    maxGold: 20000,         // [RULES] trần Gold mỗi lượt (world.json + bonus quái hạ)
    maxExp: 60000           // [RULES] trần EXP mỗi lượt
  },
  REWARD_COOLDOWN_SEC: 20,  // [RULES] khoảng cách tối thiểu giữa hai lần ghi thưởng
  // Crystal: hoàn thành Stage với tỉ lệ đúng > 85% → +1 Crystal;
  // Dungeon: mỗi 10 tầng vượt được nhận 1 Crystal. Không nhân với hệ số thưởng.
  CRYSTAL: {
    stage: { minCorrectRatio: 0.85, amount: 1 },
    dungeon: { fromMadness: true }   // Crystal hầm ngục chỉ từ quái Điên loạn (GAME.DUNGEON.MADNESS.CRYSTALS mỗi con)
  }
};

// LUYỆN TẬP (nút trên nút "Vượt ải" ở mỗi ải; games/adventure.js): giữ thứ tự câu, trả lời sai thì làm lại câu đó tới khi đủ số lần đúng.
// Không tính vượt ải, không nhiệm vụ/xếp hạng/cốt truyện, không Crystal thưởng ải, không rớt trang bị.
CONFIG.PRACTICE = {
  REWARD_RATE: 0.85,      // Gold và EXP = 85% mức của Vượt ải
  NEED_FIRST: 1,          // câu đúng ngay lần đầu: cần 1 lần đúng (đổi thành 2 nếu muốn MỌI câu phải đúng 2 lần)
  NEED_AFTER_WRONG: 2,    // đã trả lời sai: cần đúng 2 lần LIÊN TIẾP mới sang câu kế (sai nữa thì đếm lại)
  REVIVE_SEC: 2           // bị quái hạ: hồi sinh đầy HP sau bấy nhiêu giây, làm tiếp (không kết thúc lượt)
};

// V6.1 PvP (games/pvp.js). Mục [RULES] phải khớp firestore.rules (match /pvp/... và /pvprank/...; validPvp ở hồ sơ học sinh).
CONFIG.PVP = {
  ROUNDS: 3, ROUND_SEC: 120, BETWEEN_SEC: 4,                   // 3 hiệp, mỗi hiệp 2 phút; nghỉ 4 giây giữa hiệp
  DAILY_MATCHES: 3,                                            // [RULES] tối đa 3 trận/ngày (tính lúc trận bắt đầu)
  START_STAR: 5, MIN_STAR: 5, WIN_STAR: 2, LOSE_STAR: 1,       // [RULES] sao khởi đầu 5; thắng +2 (hòa tính thắng); thua −1, không xuống dưới 5
  GOLD: { win: 100, lose: 20, starDiv: 5 },                   // Vàng = floor(base × (1 + sao/starDiv)), sao = sao TRƯỚC trận (làm tròn xuống)
  CRYSTAL: { win: 1, starDiv: 10 },                            // Crystal khi thắng = floor(1 × (1 + sao/20)); thua = 0
  MAX_GOLD: 20000, MAX_CRYSTAL: 20,                            // [RULES] trần thưởng mỗi trận (validPvp)
  LOBBY_LOCK_SEC: 30, LOBBY_JOIN_MAX_SEC: 36, LOBBY_EXPIRE_SEC: 42,   // chờ 30s không hủy được; phòng chờ chỉ vào được khi tuổi < 36s; [RULES] ghi đè phòng cũ sau 40s
  FLUSH_SEC: 3, MIN_FLUSH_GAP_SEC: 2,                          // V6.11 [RULES] mỗi ~3 giây ghi 1 lần (kiêm NHỊP TIM báo còn online); Rules từ chối hai lần ghi cách nhau < 2 giây (trừ lần báo hạ K / bỏ trận X)
  IDLE_SEC: 10, IDLE_GRACE_SEC: 0,                             // V6.11 [RULES] đối thủ im lặng > 10 giây (≈ 3 nhịp liên tiếp) mà chưa xong → bị xử thua (trước đây 36 giây)
  START_GRACE_SEC: 30,                                         // V6.11: 30 giây đầu trận chưa báo đối thủ im lặng (máy họ còn đang tải câu hỏi/hình)
  MAX_FLUSH_DAMAGE: 200000,                                    // [RULES] tổng sát thương cộng thêm tối đa mỗi lần gửi
  MIN_BATTLE_SEC: 30,                                          // [RULES] báo kết quả cách lúc bắt đầu ≥ 30 giây
  SETTLE_WAIT_SEC: 90, ORPHAN_MIN: 10, CACHE_SEC: 300          // chờ chốt tối đa 90s; trận bỏ dở > 10 phút tính thua; nhớ hồ sơ PvP 5 phút
};

// RANKED (games/ranked.js): đấu với BẢN CHỤP của một bạn cùng lớp có hạng gần mình (B không cần online). Mọi mục [RULES] phải khớp khối `match /ranked/...` trong rules.
CONFIG.RANKED = {
  DAILY_MATCHES: 5,        // [RULES] tối đa số trận mỗi ngày (tính cả thắng và thua; tính lúc BẮT ĐẦU trận để không bỏ dở né giới hạn); reset 0 giờ giờ VN
  START_POINTS: 10,        // [RULES] điểm tặng khi lần đầu vào Ranked
  WIN_BASE: 10,            // [RULES] thắng được WIN_BASE + max(0, điểm B − điểm A)
  MAX_DIFF: 100,           // [RULES] trần phần chênh lệch được cộng (chặn báo thắng gian lận với đối thủ cực mạnh)
  RANK_RANGE: 10,          // chọn B ngẫu nhiên trong ±RANK_RANGE hạng quanh A (cả trên lẫn dưới)
  LEVEL_RANGE: 10,         // ghép tự động ưu tiên B lệch cấp ≤ LEVEL_RANGE so với A (chỉ lọc trong tài liệu lớp đã đọc: không tốn thêm đọc/ghi)
  MIN_BATTLE_SEC: 10,      // [RULES] báo thắng phải cách lúc bắt đầu ≥ ngần này giây
  CACHE_SEC: 300,          // dùng lại tài liệu lớp đã đọc trong 5 phút khi mở bảng (chỉ ở trình duyệt)
  TOP: 10                  // chỉ top 10 được hiển thị/xếp hạng/thưởng
};

// V6.6 — XÁC NHẬN MÁY TRƯỜNG (js/schoolpc.js): ENABLED = true thì web chỉ chạy trên trình duyệt có localStorage[KEY] === "true".
// Cách cấp: trước giờ học, mở web ở từng máy trường với ?PARAM=SECRET (vd ?setup=MA_BI_MAT) — web ghi KEY = "true" rồi xóa tham số khỏi thanh địa chỉ.
// Gỡ khỏi một máy: mở ?CLEAR_PARAM=SECRET. Đổi SECRET ở đây (và cấp lại cho máy trường) nếu bí mật bị lộ. ENABLED = false để tắt hẳn.
// LƯU Ý: đây chỉ là rào cản mức cơ bản (mã nằm trong file JS; học sinh rành kỹ thuật có thể tự ghi localStorage hoặc lấy đường link).
CONFIG.SCHOOL_PC = { ENABLED: true, PARAM: 'setup', CLEAR_PARAM: 'unsetup', SECRET: '65148435', KEY: 'isSchoolPc' };

// Boss Raid (games/boss-battle.js). Mọi mục [RULES] phải khớp khối `match /raids/...` trong firestore.rules (sửa cả hai nơi rồi Publish lại rules).
// V6.6: GIÁO VIÊN MỞ RAID ở trang admin (config/raidOpen { Grade, Id, Open, OpenedAt }): một khối mỗi lần, mở bao nhiêu lần/ngày cũng được, không còn lịch tuần/giờ cố định.
// Mỗi đợt CHỈ 1 Boss (random theo khối + mã đợt), kéo dài tối đa BOSS_MIN phút (hết giờ mà chưa hạ = THẤT BẠI); Boss bị hạ hoặc hết giờ thì đợt kết thúc.
CONFIG.RAID = {
  // BOSS TỰ ĐỘNG (games/raid-auto.js). SETTLE_SEC / FAIL_RATE / REWARDS dùng CHUNG cho cả Boss do giáo viên mở (giáo viên chốt = thưởng THÊM; không tính vào giới hạn ngày).
  AUTO: {
    ENABLED: true,
    FROM_HOUR: 18, TO_HOUR: 22,            // [RULES autoHour()] giờ VN được TẠO Boss mới
    COOLDOWN_MIN: 15,                      // [RULES prevEnded()] Boss kết thúc (bị hạ hoặc hết giờ) → sau ngần này phút mới có Boss mới
    DAILY_LIMIT: 3,                        // mỗi học sinh tối đa 3 Boss tự động/ngày, đếm ở trình duyệt
    SETTLE_SEC: 30,                        // [RULES: ngừng nhận sát thương sau 25s, nhận thưởng sau 27s] Boss bị hạ/hết giờ → chờ ngần này giây mới hiện bảng xếp hạng và trả thưởng
    FAIL_RATE: 0.5,                        // hết giờ chưa hạ: nhận 50% (làm tròn xuống)
    REWARDS: [                             // [RULES validRaidClaim] sửa số ở đây phải sửa cả firestore.rules
      { upTo: 1, gold: 1000, crystals: 7 }, { upTo: 2, gold: 700, crystals: 5 }, { upTo: 3, gold: 700, crystals: 3 },
      { upTo: 10, gold: 500, crystals: 3 }, { upTo: 20, gold: 300, crystals: 1 }
    ]
  },
  OPEN_CACHE_SEC: 30,                      // học sinh bấm Raid: đọc config/raidOpen (1 lượt), nhớ bấy nhiêu giây. Tăng = ít đọc hơn nhưng vào đợt mới chậm hơn
  START_PLAYERS: 1,                        // [RULES startPlayers()] đủ ngần này người bấm vào thì Boss xuất hiện. TẠM THỜI = 1 (người đầu tiên vào là Boss bắt đầu ngay, không còn phòng chờ). Muốn khôi phục: đặt 5 ở đây VÀ trong startPlayers() của firestore.rules
  MAX_PLAYERS: 70,                         // [RULES] tối đa người chơi mỗi Boss
  BOSS_MIN: 15,                            // [RULES] thời gian tối đa mỗi Boss (phút); quá giờ mà chưa hạ = thất bại
  LOBBY_POLL_SEC: 15, LOBBY_MAX_MIN: 10,   // phòng chờ: cứ 15 giây đọc 1 lần xem đủ người chưa; chờ tối đa 10 phút rồi dừng (bấm lại để chờ tiếp)
  SEND_GRACE_SEC: 25,                      // [RULES] sau khi Boss bị hạ / hết giờ chỉ còn nhận lượt gửi sát thương cuối trong ngần này giây (để chốt hạng)
  // V6.11: ĐỒNG BỘ SÁT THƯƠNG — mỗi lần gửi = 1 GHI + 1 ĐỌC (Rules không tốn đọc). Cả Boss nằm trong MỘT tài liệu (xem firestore.rules).
  FLUSH_SEC: 30,                           // chu kỳ gửi + đọc HP Boss bình thường (giây). 60 = tiết kiệm hơn, 20 = mượt hơn (xem bảng chi phí trong hướng dẫn)
  MIN_FLUSH_GAP_SEC: 25,                   // [RULES gapMs()] khoảng cách tối thiểu giữa hai lần ghi của một người (≈ 0,85 × FLUSH_SEC)
  // GIAI ĐOẠN CUỐI: Boss đã mất ≥ END_PCT% HP VÀ (theo tốc độ gần nhất) sẽ gục trong ≤ END_ETA_SEC giây → gửi dày hơn (END_FLUSH_SEC) để báo hạ Boss nhanh.
  END_PCT: 85,                             // [RULES gapMs()] ngưỡng % HP đã mất để Rules cho phép khoảng cách ngắn
  END_FLUSH_SEC: 10,                       // chu kỳ gửi ở giai đoạn cuối
  END_MIN_GAP_SEC: 8,                      // [RULES gapMs()] khoảng cách tối thiểu ở giai đoạn cuối
  END_ETA_SEC: 75,                         // chỉ vào giai đoạn cuối khi ước tính còn ≤ ngần này giây nữa là hạ Boss
  MAX_DPS: 600, DMG_SLACK: 6000,           // [RULES maxDmg()] trần mỗi lần gửi = MAX_DPS × giây kể từ lần gửi trước + DMG_SLACK (chống gian lận khi chu kỳ ngắn); client tự cắt theo trần này
  MAX_FLUSH_DAMAGE: 120000,                // [RULES] trần tuyệt đối mỗi lần gửi; phần dư gửi lần sau
  SHOW_TOP_IN_BATTLE: false,               // V6.11: false = che bảng top sát thương trong trận (chỉ hiện sau khi trận kết thúc)
  // V6.9: hiệu ứng HP Boss tụt DẦN DẦN (không nhảy bậc). TAU_SEC = hằng số thời gian làm mượt (nhỏ = tụt nhanh); khi máy khác hạ Boss dùng DEFEAT_TAU_SEC (chậm hơn, nhìn rõ).
  HP_DRAIN_TAU_SEC: 0.35, DEFEAT_TAU_SEC: 0.8,
  // Ít người thì tăng sát thương: dưới FEW_PLAYERS_UNTIL người, mỗi người thiếu tăng thêm FEW_PLAYERS_BONUS (0,10 = +10%) sát thương cho mọi người chơi.
  // (5 người = +50%.) Số người lấy từ trường Players của Boss, đọc mỗi chu kỳ gửi — không tốn thêm lượt đọc.
  FEW_PLAYERS_UNTIL: 10, FEW_PLAYERS_BONUS: 0.10,
  COUNTER_SEC: 20,                         // Boss phản công mỗi 20 giây (đồng hồ đếm ngược ở trình duyệt, không đồng bộ), ngoài lần đánh khi trả lời sai
  // KỸ NĂNG CUỐI của Boss: mỗi lần Boss mất thêm ULT_EVERY_PCT% HP tối đa (75% → 50% → 25% còn lại) Boss tung kỹ năng cuối gây ULT_DAMAGE sát thương lên TẤT CẢ người chơi
  // (sát thương cố định, không trừ DEF). Kiểm tra mỗi giây ở trình duyệt từ HP Boss đã đồng bộ (cập nhật mỗi FLUSH_SEC); người vào trễ không bị "bù" các lần đã qua.
  // File JSON của Boss có thể ghi "ultimate": { "name": "Tên kỹ năng", "damage": 800 } để đổi tên/sát thương.
  ULT_EVERY_PCT: 25,
  ULT_DAMAGE: 500,
  REVIVE_SEC: 10,                          // hồi sinh sau khi bị hạ gục (Plan 5.2)
  TOP: 20,                                 // V6.11: chỉ top 20 sát thương được xếp hạng/thưởng
  BOSS_HP: { '6': 50000, '7': 50000, '8': 50000, '9': 50000 },   // DỰ PHÒNG: chỉ dùng khi assets/raid/raid_boss.json không có stats.HP hợp lệ (HP thật lấy từ raid_boss.json; rules chấp nhận 1.000–5.000.000)
  BOSS_LIST_FILE: 'assets/raid/raid_bosses.json',   // DANH SÁCH Boss (random theo ngày/khối/lượt); mỗi Boss một file JSON riêng (HP, ATK, DEF, sprite…)
  BOSS_FILE: 'assets/raid/raid_boss.json'  // ATK/DEF/CRIT + sprite của Boss (thay ảnh trong assets/raid/)
};

// Bảng xếp hạng THEO TUẦN theo khối (js/leaderboard.js). Mốc reset tuần: 07:00 sáng thứ Hai giờ Việt Nam (UTC+7),
// trùng 00:00 UTC thứ Hai nên firestore.rules tính được bằng request.time.   [RULES] WeekStart
// Đổi NGHỀ (Archer/Mage/Warrior) tối đa 1 lần mỗi CLASS_CHANGE_HOURS giờ (đổi giới tính/kiểu nhân vật CÙNG nghề không giới hạn).
// Mốc đổi gần nhất lưu ở hồ sơ (ClassChangedAt, giờ máy chủ) nên đếm ngược ở trình duyệt không tốn thêm lượt đọc. [RULES] khớp validCharacter() trong firestore.rules.
CONFIG.CLASS_CHANGE_HOURS = 5;   // [RULES] khớp duration.value(5, 'h') trong validCharacter
// Màn Trang bị: cắt bấy nhiêu px bên PHẢI mỗi khung sprite nhân vật (px của ảnh gốc), xem Inventory.startPortrait.
CONFIG.PORTRAIT_CROP_RIGHT = 50;

CONFIG.RANK = {
  TOP: 10, REFRESH_SEC: 300,   // chỉ top 10 có hạng; mỗi học sinh tải mới tối đa 1 lần / 5 phút / tab (chỉ ở trình duyệt)
  GRADE_BOARD_ENABLED: true,   // V6.14: bảng KHỐI đã MỞ LẠI (top 10 mỗi tab, ≤ 10 lượt đọc, cache 5 phút/tab). Đặt false để tắt lại, tab vẫn hiện nhưng không truy vấn Firestore
  // Phạm vi bảng: 'room' = theo LỚP (vd 6/5), 'grade' = theo KHỐI. Mỗi bảng (phạm vi × tab: Ải, Hầm ngục 1, Hầm ngục 2) có phần thưởng riêng.
  // Thưởng cho TOP 10, chia bậc: hạng 1, hạng 2, hạng 3, hạng 4–10; mỗi bậc gồm Gold và Crystal (mặc định 100 Gold + 3/2/1/1 Crystal).
  // Đây chỉ để HIỂN THỊ trên bảng xếp hạng; số thật do giáo viên nhập ở trang admin khi chốt (giữ hai nơi khớp nhau).
  REWARDS: {
    room:  { stage: { top1: { gold: 3000, crystals: 10 }, top2: { gold: 2000, crystals: 7 }, top3: { gold: 1000, crystals: 5 }, top4_10: { gold: 700, crystals: 3 } },
             dungeon1: { top1: { gold: 1000, crystals: 10 }, top2: { gold: 1500, crystals: 7 }, top3: { gold: 1000, crystals: 5 }, top4_10: { gold: 700, crystals: 3 } }, 
             dungeon2: { top1: { gold: 1000, crystals: 15 }, top2: { gold: 1500, crystals: 10 }, top3: { gold: 1000, crystals: 7 }, top4_10: { gold: 700, crystals: 5 } } },
    grade: { stage: { top1: { gold: 4000, crystals: 15 }, top2: { gold: 2500, crystals: 10 }, top3: { gold: 1500, crystals: 7 }, top4_10: { gold: 1000, crystals: 5 } }, 
             dungeon1: { top1: { gold: 1500, crystals: 15 }, top2: { gold: 1500, crystals: 10 }, top3: { gold: 1500, crystals: 7 }, top4_10: { gold: 1500, crystals: 5 } }, 
             dungeon2: { top1: { gold: 1500, crystals: 15 }, top2: { gold: 1500, crystals: 10 }, top3: { gold: 1500, crystals: 7 }, top4_10: { gold: 1500, crystals: 5 } } }
  }
};

CONFIG.SLOTS = [
  { id: 'weapon', name: 'Vũ khí' }, { id: 'armor', name: 'Giáp' }, { id: 'helmet', name: 'Mũ' },
  { id: 'accessory', name: 'Phụ kiện' }
];

// Phẩm chất vật phẩm (trường "quality" trong equipments.json, không phân biệt hoa/thường).
CONFIG.QUALITIES = {
  normal: { name: 'Thường', color: '#b8c5a6' },
  uncommon: { name: 'Tốt', color: '#6fd36f' },
  rare: { name: 'Hiếm', color: '#5aa9ff' },
  epic: { name: 'Sử thi', color: '#c070ff' },
  legendary: { name: 'Huyền thoại', color: '#ffb02e' },
  divine: { name: 'Thần thánh', color: '#d4af37' }   // vàng ánh kim; khung assets/ui/devine_frame.png
};
CONFIG.quality = function (key) {
  return this.QUALITIES[String(key || 'normal').toLowerCase()] || { name: String(key), color: '#b8c5a6' };
};
// Tên nghề dùng cho ràng buộc "class" của vật phẩm (khóa trùng Character.classKey).
CONFIG.CLASS_NAMES = { warrior: 'Chiến binh', archer: 'Cung thủ', mage: 'Pháp sư' };
CONFIG.normalizeClass = function (name) {
  const key = String(name || '').trim().toLowerCase();
  return key === 'magical' ? 'mage' : key;
};
// Hiệu ứng trang bị (Giai đoạn 3): khóa = type viết thường bỏ ký tự lạ; text(x) = mô tả hiển thị. Cơ chế ở js/effects.js.
// Kho đồ gộp: tối đa STACK_MAX món cùng loại (lưu "warlord_sword 5"); bán cho NPC = SELL_RATIO × giá mua (làm tròn LÊN, cả Gold và Crystal).
CONFIG.STACK_MAX = 10;
// Vòng quay may mắn (js/wheel.js, assets/wheel/wheel.json): SPINS_PER_DAY lượt/ngày lưu trong trình duyệt (ngày giờ VN); MAX_* khớp trần của firestore.rules (validWheel).
// Phí quay: lượt đầu trong ngày COST_BASE Gold, mỗi lượt sau +COST_STEP (đổi trong wheel.json → "cost"); MAX_COST là trần phí [RULES: Gold giảm tối đa 2000 mỗi lượt quay].
CONFIG.WHEEL = { SPINS_PER_DAY: 5, MAX_GOLD: 5000, MAX_CRYSTAL: 10, MIN_GAP_SEC: 3, COST_BASE: 500, COST_STEP: 100, MAX_COST: 2000 };
// Giá BÁN cho NPC của vật phẩm CHỈ RƠI (không ghi giá, không mua được trong Cửa hàng): theo phẩm chất, tính bằng Crystal (không có Gold).
CONFIG.DROP_ONLY_SELL_CRYSTALS = { epic: 4, legendary: 7, divine: 50 };   // Crystal khi bán món CHỈ RƠI (V7: epic 4 | legendary 5000G + 7 | divine 15000G + 50)
CONFIG.DROP_ONLY_SELL_GOLD = { epic: 0, legendary: 5000, divine: 15000 };   // Gold kèm theo khi bán món CHỈ RƠI (Rules validSell cho phép tới 50000 Gold và 50 Crystal mỗi bản)
// CHỐNG GIAN LẬN (V8.3): trần Vàng/EXP/Crystal NHẬN ĐƯỢC mỗi ngày (giờ VN), lưu ở hồ sơ trường Day. [RULES] dayOk(): 400000 / 1500000 / 400 — sửa phải sửa cả firestore.rules.
// Vượt trần: phần thưởng bị cắt cho vừa phần còn lại (thông báo cho học sinh), không bị lỗi.
CONFIG.ANTICHEAT = { DAY_GOLD: 400000, DAY_EXP: 1500000, DAY_CRYSTAL: 400 };
// Giới hạn thời gian chơi mỗi ngày (giờ Việt Nam), đếm ở trình duyệt (js/playtime.js).
CONFIG.PLAYTIME = { LIMIT_SEC: 90 * 60, WARN_SEC: 600, IDLE_SEC: 120 };
CONFIG.SELL_RATIO = 0.5;
CONFIG.BURN_MAX_STACKS = 10;   // Thiêu đốt: tối đa 10 tầng
CONFIG.EFFECTS = {
  burn: { name: 'Thiêu đốt', text: x => `Mỗi đòn tấn công tích 1 tầng (tối đa 10), mỗi tầng gây thêm ${x} sát thương; mất hết tầng khi bị tấn công` },
  pierce: { name: 'Xuyên giáp', text: x => `Bỏ qua ${x}% Thủ của kẻ địch` },
  blessing: { name: 'Ban phước', text: x => `Hồi ${x}% Máu tối đa mỗi lượt` },
  steallife: { name: 'Đoạt huyết', text: x => `Hồi HP bằng ${x}% sát thương đã gây ra` },
  thorns: { name: 'Gai góc', text: x => `Gây ${x} sát thương khi bị tấn công` },
  ambush: { name: 'Đột kích', text: x => `Tăng ${x}% sát thương khi chí mạng` },
  holyshield: { name: 'Thánh thuẫn', text: x => `${x}% sát thương nhận vào bằng 0` },
  sturdy: { name: 'Cường tráng', text: x => `Giảm ${x}% sát thương khi bị chí mạng` },
  smite: { name: 'Trừng phạt', text: x => `${x}% gây thêm sát thương bằng 25% Máu kẻ địch (tối đa 2500)` },
  berserk: { name: 'Cuồng chiến', text: x => `Mỗi 10% Máu đã mất tăng ${x}% sát thương gây ra` },
  // V6.5 — chỉ phẩm chất Thần thánh: holylight {type, stat, value} = tăng value cho chỉ số `stat` (HP/ATK/DEF/CRIT) MỖI CẤP người chơi; holyaura (mốc bộ đồ) = hào quang vàng (chỉ hình ảnh)
  holylight: { name: 'Thánh quang', text: (x, e) => { const st = String((e && e.stat) || 'ATK').toUpperCase(); const names = { HP: 'Máu', ATK: 'Công', DEF: 'Thủ', CRIT: 'Chí mạng' }; return `Tăng ${x}${st === 'CRIT' ? '%' : ''} ${names[st] || st} mỗi cấp độ người chơi`; } },
  holyaura: { name: 'Hào quang thánh quang', text: () => 'Hào quang thần thánh' }
};
CONFIG.EFFECT_NAMES = { recovery: 'Hồi phục', reducedmg: 'Giảm sát thương nhận', increasedmg: 'Tăng sát thương gây ra', steallife: 'Hút máu', lucky: 'May mắn' };

// Metadata vật phẩm được nạp từ assets/items/equipments.json (khóa = ID dạng chữ); Firestore chỉ lưu ID đã sở hữu/đang mặc, chỉ số trang bị cộng ở trình duyệt.
CONFIG.ITEMS = [];
CONFIG.itemsLoaded = false;
CONFIG.itemsPromise = null;
CONFIG.loadItems = function () {
  if (this.itemsLoaded) return Promise.resolve();
  if (!this.itemsPromise) {
    this.itemsPromise = fetch('assets/items/equipments.json')
      .then(response => {
        if (!response.ok) throw new Error(`Không tải được danh mục trang bị (${response.status}).`);
        return response.json();
      })
      .then(catalog => {
        if (!catalog || typeof catalog !== 'object' || Array.isArray(catalog)) {
          throw new Error('Danh mục trang bị không đúng định dạng.');
        }
        const validSlots = new Set(this.SLOTS.map(slot => slot.id));
        const items = Object.entries(catalog).map(([id, item]) => {
          // ID vật phẩm dạng chữ thường không dấu (vd iron_sword, warlord_armor); khớp bảng trong firestore.rules.
          if (!/^[a-z][a-z0-9_]{2,40}$/.test(id)) throw new Error(`ID trang bị "${id}" không hợp lệ (chỉ dùng chữ thường không dấu, số, dấu gạch dưới; ví dụ iron_sword).`);
          const slot = String(item.slot || '').toLowerCase();
          const gold = Number(item.price && item.price.gold);
          const gems = Number(item.price && item.price.gem);
          if (!item.name || !validSlots.has(slot) || !Number.isSafeInteger(gold) || gold < 0
            || !Number.isSafeInteger(gems) || gems < 0 || !item.stats || typeof item.stats !== 'object') {
            throw new Error(`Thông tin trang bị ${id} trong equipments.json không hợp lệ.`);
          }
          return {
            id, slot, name: item.name, price: gold, gemPrice: gems,
            dropOnly: gold === 0 && gems === 0,   // không ghi giá (price rỗng/0) = chỉ nhận từ phần thưởng rơi, không bán trong Cửa hàng
            power: Object.values(item.stats).some(value => Number(value) !== 0),
            bonus: item.stats, effect: item.effect,
            // bộ đồ: trường "set" nếu có, mặc định = phần trước dấu _ đầu tiên của id (warlord_sword → warlord); hiệu ứng bộ khai báo trong assets/items/sets.json
            set: typeof item.set === 'string' && item.set.trim() ? item.set.trim().toLowerCase() : id.split('_')[0],
            // đường dẫn tương đối (catalog có thể ghi "/assets/..." → bỏ dấu "/" đầu để chạy được trên GitHub Pages)
            image: typeof item.image === 'string' ? item.image.replace(/^\/+/, '') : '',
            quality: String(item.quality || 'normal').toLowerCase(),
            // class: mảng nghề được dùng; rỗng/thiếu = mọi nghề
            classes: Array.isArray(item.class) ? item.class.map(c => this.normalizeClass(c)).filter(Boolean) : []
          };
        });
        if (!items.length) throw new Error('Danh mục equipments.json đang trống.');
        this.ITEMS = items;
        this.itemsLoaded = true;
        return this.loadSets();   // hiệu ứng bộ đồ (không có file thì bỏ qua)
      })
      .catch(error => {
        this.itemsPromise = null;
        throw error;
      });
  }
  return this.itemsPromise;
};

// ----- Hiệu ứng BỘ ĐỒ: assets/items/sets.json (hoặc set.json) -----
// { "warlord": { "name": "Bộ Chiến Thần", "2": [ {"type":"Pierce","value":10} ], "4": [ {...}, {...} ] } }  — khóa số = số món đang mặc; mỗi mốc là một effect {type,value} hoặc mảng.
CONFIG.SETS = {};
CONFIG.loadSets = function () {
  const get = url => fetch(url).then(r => (r.ok ? r.json() : null)).catch(() => null);
  return get('assets/items/sets.json').then(data => data || get('assets/items/set.json')).then(data => {
    const sets = {};
    Object.entries(data && typeof data === 'object' ? data : {}).forEach(([key, def]) => {
      const tiers = Object.entries(def || {}).filter(([k]) => /^\d+$/.test(k) && Number(k) > 0)
        .map(([k, v]) => ({ count: Number(k), effects: (Array.isArray(v) ? v : v ? [v] : []).filter(e => e && e.type) }))
        .filter(t => t.effects.length).sort((a, b) => a.count - b.count);
      if (tiers.length) sets[key.toLowerCase()] = { name: (def && def.name) || key, tiers };
    });
    CONFIG.SETS = sets;
  });
};
// ----- Hầm ngục theo tầng: phẩm chất quái của một tầng (theo hầm ngục 1/2) và tầng bắt đầu khi vào lại -----
CONFIG.dungeonTier = function (floor, dungeonIndex) {
  const D = this.GAME.DUNGEON, tiers = D.TIERS[dungeonIndex] || D.TIERS[1];
  return (tiers.find(t => floor <= t.to) || tiers[tiers.length - 1]).type;
};
// Hệ số cân bằng của tầng (cộng thẳng): tầng 1–10 → 1,0; 11–20 → 1,1; …  Dùng cho chỉ số quái và tỉ lệ rơi vật phẩm.
CONFIG.dungeonScale = function (floor) {
  const D = this.GAME.DUNGEON;
  return 1 + D.SCALE_PER_STEP * Math.floor((Math.max(1, floor) - 1) / D.STEP);
};
// Thưởng thêm (phần trăm dạng số thập phân) khi lượt chơi đạt tầng topFloor: X0% với topFloor = XY.
CONFIG.dungeonRewardBonus = function (topFloor) {
  return this.GAME.DUNGEON.REWARD_PER_TENS * Math.floor(Math.max(0, topFloor) / 10);
};
CONFIG.dungeonStartFloor = function (best) {
  return Math.max(1, (best || 0) - this.GAME.DUNGEON.REENTRY_BACK);
};

// NHIỆM VỤ (js/quest.js). Mục [RULES] phải khớp firestore.rules (validRun/questStepOk, validQuestStart, validQuestClaim).
CONFIG.QUEST = {
  X_WEIGHTS: [20, 30, 30, 10, 10],   // tỉ lệ ra x = 1..5 (%)
  MAX_ROLLS: 5,                      // số lần roll lại mỗi nhiệm vụ (chặn ở trình duyệt); xong nhiệm vụ thì làm mới
  GOLD_BASE: 300, GOLD_STEP: 100, CRYSTAL_PER_X: 1,   // [RULES] Gold = 300 + 100 × (x² − x); Crystal = x
  EXP_BASE: 1000, EXP_STEP: 500,     // [RULES] EXP = 1000 + 500 × (x² − x) (V7); lên cấp thì nhận thêm Crystal mốc 100 cấp như phần thưởng ải
  MIN_RATIO: 0.85                    // vượt ải tính nhiệm vụ khi trả lời đúng ≥ 85% (và hạ được quái)
};
