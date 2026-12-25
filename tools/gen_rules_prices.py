#!/usr/bin/env python3
"""Sinh lại BẢNG GIÁ trong firestore.rules từ assets/items/equipments.json (chạy từ thư mục gốc website: python3 tools/gen_rules_prices.py).
Chạy mỗi khi đổi giá/thêm món trong equipments.json hoặc đổi CONFIG.SELL_RATIO / DROP_ONLY_SELL_*, rồi Publish lại firestore.rules."""
import json, math, re, sys
SELL_RATIO = 0.5                                       # CONFIG.SELL_RATIO
DROP_GOLD = {'epic': 0, 'legendary': 5000, 'divine': 15000}   # CONFIG.DROP_ONLY_SELL_GOLD
DROP_GEM = {'epic': 4, 'legendary': 7, 'divine': 50}          # CONFIG.DROP_ONLY_SELL_CRYSTALS
cat = json.load(open('assets/items/equipments.json', encoding='utf-8'))
bg, bc, sg, sc = {}, {}, {}, {}
for k, v in cat.items():
    p = v.get('price') or {}; g = int(p.get('gold') or 0); c = int(p.get('gem') or 0); q = str(v.get('quality', 'normal')).lower()
    if g == 0 and c == 0:
        sg[k], sc[k] = DROP_GOLD.get(q, 0), DROP_GEM.get(q, 0)
    else:
        bg[k], bc[k] = g, c; sg[k], sc[k] = math.ceil(g * SELL_RATIO), math.ceil(c * SELL_RATIO)
mp = lambda d: '{ ' + ', '.join(f"'{k}': {v}" for k, v in d.items() if v) + ' }' if any(d.values()) else '{}'
block = f"""      // <<PRICE_TABLES (SINH TỰ ĐỘNG bởi tools/gen_rules_prices.py từ assets/items/equipments.json — đừng sửa tay)
      // Mua: chỉ món CÓ GIÁ (món chỉ-rơi không có trong bảng nên không mua được). Bán: 50% giá (làm tròn lên); món chỉ-rơi theo phẩm chất.
      function buyGold() {{ return {mp(bg)}; }}
      function buyGem() {{ return {mp(bc)}; }}
      function buyable() {{ return [{', '.join(repr(k) for k in bg)}]; }}
      function sellGold() {{ return {mp(sg)}; }}
      function sellGem() {{ return {mp(sc)}; }}
      // PRICE_TABLES>>
"""
s = open('firestore.rules', encoding='utf-8').read()
a = s.find('      // <<PRICE_TABLES')
if a < 0: sys.exit('Không thấy dấu <<PRICE_TABLES trong firestore.rules')
b = s.index('// PRICE_TABLES>>', a); b = s.index('\n', b) + 1
open('firestore.rules', 'w', encoding='utf-8', newline='').write(s[:a] + block + s[b:])
print(f'Đã cập nhật bảng giá: {len(bg)} món bán trong Cửa hàng, {len(sg)} món có giá bán.')
