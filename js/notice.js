// THÔNG BÁO GIỮA MÀN HÌNH (V7) — thay hộp thoại của trình duyệt (alert / confirm) bằng khung thông báo trong game.
//   Notice.alert('Nội dung')                              → Promise<void>, một nút "Đã hiểu"
//   Notice.confirm('Nội dung', { ok: 'Thoát', cancel: 'Ở lại', danger: true }) → Promise<boolean> (true = đồng ý). Phím Enter = đồng ý, Esc = hủy.
// window.alert cũng được chuyển sang đây, nên mọi alert() còn sót lại sẽ hiện thành thông báo giữa màn hình.
// Lưu ý: khác confirm() của trình duyệt (làm đứng cả trang), thông báo này KHÔNG dừng đồng hồ/quái trong lúc đang chiến đấu.
const Notice = {
  root: null, resolve: null, opener: null,
  build() {
    if (this.root) return;
    const r = document.createElement('div');
    r.className = 'notice'; r.hidden = true;
    r.innerHTML = '<div class="notice-card" role="alertdialog" aria-modal="true" aria-labelledby="notice-text">'
      + '<p class="notice-text" id="notice-text"></p>'
      + '<div class="notice-actions"><button type="button" class="btn ghost notice-cancel">Hủy</button><button type="button" class="btn notice-ok">Đồng ý</button></div></div>';
    document.body.append(r);
    this.root = r;
    r.querySelector('.notice-ok').onclick = () => this.close(true);
    r.querySelector('.notice-cancel').onclick = () => this.close(false);
    r.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.preventDefault(); this.close(false); }
      else if (e.key === 'Enter') { e.preventDefault(); this.close(true); }
      else if (e.key === 'Tab') {   // giữ phím Tab trong khung thông báo
        const btns = [...r.querySelectorAll('button:not([hidden])')], i = btns.indexOf(document.activeElement);
        e.preventDefault(); btns[(i + (e.shiftKey ? -1 : 1) + btns.length) % btns.length].focus();
      }
    });
  },
  open(text, o) {
    this.build();
    if (this.resolve) this.close(false);   // đang có thông báo khác: coi như đã hủy
    const r = this.root, ok = r.querySelector('.notice-ok'), cancel = r.querySelector('.notice-cancel');
    r.querySelector('.notice-text').textContent = String(text == null ? '' : text);
    ok.textContent = o.ok || (o.cancelable ? 'Đồng ý' : 'Đã hiểu');
    cancel.textContent = o.cancel || 'Hủy';
    cancel.hidden = !o.cancelable;
    r.classList.toggle('is-danger', Boolean(o.danger));
    this.opener = document.activeElement;
    r.hidden = false;
    (o.cancelable && o.danger ? cancel : ok).focus();
    return new Promise(res => { this.resolve = res; });
  },
  close(value) {
    if (!this.resolve) return;
    const res = this.resolve; this.resolve = null;
    this.root.hidden = true;
    if (this.opener && this.opener.focus) { try { this.opener.focus(); } catch (e) { /* bỏ qua */ } }
    res(value);
  },
  alert(text, o = {}) { return this.open(text, { ...o, cancelable: false }).then(() => undefined); },
  confirm(text, o = {}) { return this.open(text, { ...o, cancelable: true }); }
};
window.alert = msg => { Notice.alert(msg); };   // thay alert() của trình duyệt bằng thông báo giữa màn hình
