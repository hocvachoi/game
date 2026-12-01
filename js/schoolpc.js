// V6.6 — XÁC NHẬN MÁY TRƯỜNG (cấu hình: CONFIG.SCHOOL_PC trong js/config.js). Nạp ngay sau config.js, trước mọi mã khác.
// - Mở web với ?setup=<SECRET> → ghi localStorage[KEY] = "true" (máy này được phép), xóa tham số khỏi thanh địa chỉ, báo "Đã xác nhận máy trường".
// - Mở web với ?unsetup=<SECRET> → xóa khóa trên máy đó. Sai SECRET: không làm gì (không báo lý do).
// - Máy không có khóa: hiện màn hình chặn phủ kín, vô hiệu hóa giao diện (inert) và đặt window.SCHOOL_PC_BLOCKED = true để main.js KHÔNG đăng ký đăng nhập/vào game.
// Rào cản mức cơ bản: học sinh rành kỹ thuật vẫn có thể tự ghi localStorage hoặc dùng lại đường link có mã.
(function () {
  // config.js khai báo `const CONFIG` nên KHÔNG có window.CONFIG; đọc trực tiếp biến toàn cục (typeof để không lỗi nếu thiếu config.js)
  const C = typeof CONFIG !== 'undefined' && CONFIG.SCHOOL_PC;
  if (!C || !C.ENABLED) return;
  const url = new URL(location.href), set = url.searchParams.get(C.PARAM), clear = url.searchParams.get(C.CLEAR_PARAM);
  let notice = '';
  try {
    if (set !== null || clear !== null) {
      if (set !== null && set === C.SECRET) { localStorage.setItem(C.KEY, 'true'); notice = 'Đã xác nhận máy trường ✓'; }
      if (clear !== null && clear === C.SECRET) { localStorage.removeItem(C.KEY); notice = 'Đã gỡ xác nhận máy trường'; }
      url.searchParams.delete(C.PARAM); url.searchParams.delete(C.CLEAR_PARAM);
      history.replaceState(null, '', url.pathname + url.search + url.hash);   // không để mã bí mật nằm lại trên thanh địa chỉ / lịch sử
    }
  } catch (e) { /* trình duyệt chặn localStorage → coi như chưa xác nhận */ }
  let ok = false;
  try { ok = localStorage.getItem(C.KEY) === 'true'; } catch (e) { ok = false; }

  const box = (css, text) => { const d = document.createElement('div'); d.style.cssText = css; d.textContent = text; return d; };
  if (ok) {
    if (notice) {
      const t = box('position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:2147483647;padding:8px 16px;background:#1f5d2e;color:#eaffea;border:3px solid #6fd36f;border-radius:8px;font:20px/1.2 system-ui,sans-serif', notice);
      document.body.append(t); setTimeout(() => t.remove(), 4000);
    }
    return;
  }
  if (notice) {   // vừa gỡ khóa trên máy này → hiện thông báo cùng màn hình chặn
    document.title = 'Máy chưa được xác nhận';
  }
  window.SCHOOL_PC_BLOCKED = true;
  Array.from(document.body.children).forEach(n => { if (n.tagName !== 'SCRIPT') n.inert = true; });
  const wall = box('position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;padding:24px;background:#080F1B;color:#F5D68C;text-align:center;font:24px/1.4 system-ui,sans-serif', '');
  const card = box('max-width:520px;padding:28px;background:#101B2D;border:4px solid #D8B65D;border-radius:10px', '');
  card.append(box('font-size:34px;margin-bottom:12px', '🔒 Chỉ dùng ở máy trường'),
    box('font-size:22px;color:#D8B65D', 'Trang này chỉ truy cập được trên máy tính ở trường. Hãy vào học trên máy của trường nhé!' + (notice ? ' (' + notice + ')' : '')));
  wall.append(card); document.body.append(wall);
})();
