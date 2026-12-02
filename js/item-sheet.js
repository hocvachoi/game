// THẺ MUA / BÁN vật phẩm (thay cho hộp thoại confirm): lớp phủ + thẻ giữa màn hình (máy tính) hoặc trượt từ đáy màn hình (điện thoại).
// ItemSheet.open({ mode: 'buy' | 'sell', item, price: { gold, gem }, onConfirm: async () => {...}, onDone }): hiện icon + tên + chỉ số + hiệu ứng,
// số lượng đang có, giá (mua) hoặc tiền nhận được (bán), số dư; nút Hủy / Xác nhận. Lỗi trả về từ onConfirm hiện ngay trong thẻ.
const ItemSheet = {
  node: null,
  close() {
    if (!this.node) return;
    document.removeEventListener('keydown', this.onKey);
    this.node.remove(); this.node = null;
  },
  onKey(e) { if (e.key === 'Escape') ItemSheet.close(); },
  money(p) {
    const parts = [];
    if (p.gold > 0 || p.gem <= 0) parts.push(`${p.gold.toLocaleString('vi-VN')} Gold`);
    if (p.gem > 0) parts.push(`${p.gem} Crystal`);
    return parts.join(' + ');
  },
  // Ô chọn số lượng: [−] [số] [+] [Tất cả]. Trả về { node, get() } (get() ép số về 1..max). onChange(v) gọi mỗi khi đổi.
  qty(max, value, onChange) {
    const wrap = el('div', 'qty-ctl'), input = document.createElement('input');
    const minus = el('button', 'btn ghost qty-btn', '−'), plus = el('button', 'btn ghost qty-btn', '+'), all = el('button', 'btn ghost qty-all', 'Tất cả');
    minus.type = plus.type = all.type = 'button';
    input.type = 'number'; input.min = '1'; input.max = String(max); input.inputMode = 'numeric'; input.className = 'qty-input'; input.setAttribute('aria-label', 'Số lượng bán');
    const set = v => { v = Math.max(1, Math.min(max, Math.floor(Number(v)) || 1)); input.value = String(v); onChange(v); return v; };
    minus.onclick = () => set(Number(input.value) - 1); plus.onclick = () => set(Number(input.value) + 1); all.onclick = () => set(max);
    input.onchange = () => set(input.value);
    input.value = String(Math.max(1, Math.min(max, value || 1)));
    wrap.append(minus, input, plus, all);
    return { node: wrap, get: () => set(input.value) };
  },
  open({ mode, item, price, maxQty = 1, onConfirm, onDone }) {
    this.close();
    const buy = mode === 'buy', d = Player.data, q = CONFIG.quality(item.quality), have = Player.count(item.id);
    const back = el('div', 'sheet-backdrop'), card = el('div', 'sheet-card');
    card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); card.setAttribute('aria-label', `${buy ? 'Mua' : 'Bán'} ${item.name}`);
    card.style.setProperty('--q', q.color);
    back.onclick = e => { if (e.target === back) this.close(); };

    const head = el('div', 'sheet-head'), names = el('div', 'sheet-names');
    names.append(el('b', 'sheet-name', item.name), Inventory.qualityBadge(item),
      el('p', 'sheet-sub', `${Inventory.slotName(item.slot)} · ${Player.classLabel(item)}`));
    head.append(Inventory.icon(item), names);
    const rows = [head, el('p', 'sheet-stats', Inventory.bonusText(item))];
    const effect = Inventory.effectText(item);
    if (effect) rows.push(el('p', 'sheet-effect', `Hiệu ứng: ${effect}`));
    Inventory.setLines(item).forEach((line, i) => rows.push(el('p', i ? 'sheet-set-line' : 'sheet-set', line)));
    rows.push(el('p', 'sheet-have', `Đang có: ${have}/${CONFIG.STACK_MAX}`));
    const priceRow = el('div', 'sheet-price'), priceVal = el('b', '', this.money(price));
    priceRow.append(el('span', '', buy ? 'Giá mua' : 'Bạn nhận'), priceVal);
    let qtyCtl = null;
    const ok = el('button', 'btn', buy ? 'Mua' : 'Bán');
    if (!buy && maxQty > 1) {   // bán: chọn số lượng (1 … số bản được phép bán)
      qtyCtl = this.qty(maxQty, 1, v => { priceVal.textContent = this.money({ gold: price.gold * v, gem: price.gem * v }); ok.textContent = `Bán ×${v}`; });
      rows.push(el('p', 'sheet-have', `Số lượng bán (tối đa ${maxQty}):`), qtyCtl.node);
    }
    rows.push(priceRow);
    rows.push(el('p', 'sheet-balance', `Số dư: ${d.gold.toLocaleString('vi-VN')} Gold · ${d.crystals} Crystal`));
    const msg = el('p', 'sheet-msg'); msg.setAttribute('role', 'status');
    const cancel = el('button', 'btn ghost', 'Hủy');
    cancel.type = ok.type = 'button';
    cancel.onclick = () => this.close();
    const poor = buy && (d.gold < price.gold || d.crystals < price.gem);
    if (poor) { msg.textContent = `Không đủ tiền: cần ${this.money(price)}.`; msg.classList.add('is-error'); ok.disabled = true; }
    ok.onclick = async () => {
      if (Ui.busy) return;
      Ui.busy = true; ok.disabled = cancel.disabled = true; msg.className = 'sheet-msg'; msg.textContent = 'Đang xử lý…';
      try { const n = qtyCtl ? qtyCtl.get() : 1; await onConfirm(n); this.close(); if (onDone) onDone(n); }
      catch (e) { msg.textContent = e.message || 'Không thực hiện được. Vui lòng thử lại.'; msg.classList.add('is-error'); ok.disabled = poor; cancel.disabled = false; }
      finally { Ui.busy = false; }
    };
    const actions = el('div', 'sheet-actions'); actions.append(cancel, ok);
    card.append(...rows, msg, actions);
    back.append(card); document.body.append(back);
    this.node = back; document.addEventListener('keydown', this.onKey);
    (poor ? cancel : ok).focus();
  },

  // Bán nhiều vật phẩm: rows = [{ item, max }] (max = số bản được phép bán). Mỗi dòng có ô chọn số lượng; tổng tiền cập nhật ngay.
  // onConfirm(list = [{ id, qty }]) → kết quả của Player.sellMany; onDone(result) chạy sau khi đóng thẻ.
  openBulk({ rows, onConfirm, onDone }) {
    this.close();
    const d = Player.data, back = el('div', 'sheet-backdrop'), card = el('div', 'sheet-card bulk-card');
    card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true'); card.setAttribute('aria-label', 'Bán nhiều vật phẩm');
    back.onclick = e => { if (e.target === back) this.close(); };
    const qty = rows.map(() => 1), list = el('div', 'bulk-list ui-scroll');
    const totalVal = el('b', ''), ok = el('button', 'btn', 'Bán');
    const total = () => rows.reduce((t, r, i) => { const p = Player.sellPrice(r.item); return { gold: t.gold + p.gold * qty[i], gem: t.gem + p.gem * qty[i] }; }, { gold: 0, gem: 0 });
    const refresh = () => {
      totalVal.textContent = this.money(total());
      ok.textContent = `Bán ${qty.reduce((a, b) => a + b, 0)} vật phẩm`;
    };
    rows.forEach((r, i) => {
      const row = el('div', 'bulk-row'), names = el('div', 'bulk-names');
      const p = Player.sellPrice(r.item), sub = el('small', '', `${this.money(p)} / bản · có ${Player.count(r.item.id)}`);
      names.append(el('b', '', r.item.name), sub);
      const c = this.qty(r.max, 1, v => { qty[i] = v; refresh(); });
      row.append(Inventory.icon(r.item), names, c.node);
      row.getQty = c.get;
      list.append(row);
    });
    const priceRow = el('div', 'sheet-price'); priceRow.append(el('span', '', 'Bạn nhận'), totalVal);
    const msg = el('p', 'sheet-msg'); msg.setAttribute('role', 'status');
    const cancel = el('button', 'btn ghost', 'Hủy'); cancel.type = ok.type = 'button';
    cancel.onclick = () => this.close();
    ok.onclick = async () => {
      if (Ui.busy) return;
      const picked = rows.map((r, i) => ({ id: r.item.id, qty: list.children[i].getQty() }));
      Ui.busy = true; ok.disabled = cancel.disabled = true; msg.className = 'sheet-msg'; msg.textContent = 'Đang bán… (mỗi loại một lượt lưu)';
      try { const res = await onConfirm(picked); this.close(); if (onDone) onDone(res); }
      catch (e) { msg.textContent = e.message || 'Không thực hiện được. Vui lòng thử lại.'; msg.classList.add('is-error'); ok.disabled = false; cancel.disabled = false; }
      finally { Ui.busy = false; }
    };
    const actions = el('div', 'sheet-actions'); actions.append(cancel, ok);
    card.append(el('b', 'sheet-name', `Bán nhiều vật phẩm (${rows.length} loại)`), list, priceRow,
      el('p', 'sheet-balance', `Số dư: ${d.gold.toLocaleString('vi-VN')} Gold · ${d.crystals} Crystal`), msg, actions);
    back.append(card); document.body.append(back);
    this.node = back; document.addEventListener('keydown', this.onKey);
    refresh(); ok.focus();
  }
};
