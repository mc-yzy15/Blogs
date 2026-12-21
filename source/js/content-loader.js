(function () {
  'use strict';
  // 广告位：只填充主题预留的 .rec-card 位置，内容为「广告位招租」。
  // 不做地区检测、不弹广告拦截提示、不加浮动/侧边广告。
  var SLOT_HTML =
    '<a class="ad-slot-card" href="/link/" aria-label="广告位招租，查看投放方式">' +
    '<span class="ad-label">广告</span>' +
    '<span class="ad-title">广告位招租</span>' +
    '<span class="ad-desc">首页 · 侧边栏 · 文章页位置可选</span>' +
    '<span class="ad-cta">联系投放</span></a>';

  function fillSlots() {
    var slots = document.querySelectorAll('.rec-card');
    for (var i = 0; i < slots.length; i++) {
      if (!slots[i].querySelector('.ad-slot-card')) {
        slots[i].innerHTML = SLOT_HTML;
      }
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', fillSlots);
  } else {
    fillSlots();
  }
})();
