(function () {
  'use strict';
  // 广告位分流：国内 / 国外访客看到不同定价与文案，位置不同价格不同。
  // 广告位本身可被拦截器过滤（不做不可拦截的浮动广告），
  // 检测到拦截时弹一次礼貌提示，可关闭、会话内不重复。
  var GITHUB_URL = 'https://github.com/mc-yzy15';
  var TELEGRAM_URL = 'https://t.me/ShuangXiang_Dddddavidd_bot';
  var CACHE_KEY = 'visitor_region';
  var CACHE_TTL = 86400000;

  var POSITIONS = {
    aside: { cn: '侧边栏', priceCN: '¥30/月', priceIntl: '$5/mo', labelIntl: 'Sidebar' },
    index: { cn: '首页信息流', priceCN: '¥50/月', priceIntl: '$10/mo', labelIntl: 'Homepage feed' },
    post: { cn: '文章页', priceCN: '¥40/月', priceIntl: '$8/mo', labelIntl: 'Article page' }
  };

  function cardHTML(pos, isChina) {
    var p = POSITIONS[pos] || POSITIONS.index;
    if (isChina) {
      return '<div class="ad-slot-card" role="complementary" aria-label="广告位招租">' +
        '<span class="ad-label">广告 · ' + p.cn + '</span>' +
        '<span class="ad-title">广告位招租 ' + p.priceCN + '</span>' +
        '<span class="ad-desc">长期合作可享折扣 · 加密货币结算（SOL / 波场）</span>' +
        '<span class="ad-actions">' +
        '<a class="ad-cta" href="' + GITHUB_URL + '" target="_blank" rel="noopener">GitHub 联系（推荐）</a>' +
        '<a class="ad-cta ad-cta-secondary" href="' + TELEGRAM_URL + '" target="_blank" rel="noopener">Telegram</a>' +
        '</span></div>';
    }
    return '<div class="ad-slot-card" role="complementary" aria-label="Ad space available">' +
      '<span class="ad-label">Ad · ' + p.labelIntl + '</span>' +
      '<span class="ad-title">Ad Space Available ' + p.priceIntl + '</span>' +
      '<span class="ad-desc">Crypto payment accepted (SOL / TRON). Get in touch:</span>' +
      '<span class="ad-actions">' +
      '<a class="ad-cta" href="' + GITHUB_URL + '" target="_blank" rel="noopener">GitHub (preferred)</a>' +
      '<a class="ad-cta ad-cta-secondary" href="' + TELEGRAM_URL + '" target="_blank" rel="noopener">Telegram</a>' +
      '</span></div>';
  }

  function positionOf(el) {
    if (el.closest && el.closest('.card-widget')) return 'aside';
    if (el.closest && el.closest('#post')) return 'post';
    return 'index';
  }

  function renderCards(isChina) {
    var slots = document.querySelectorAll('.rec-card');
    for (var i = 0; i < slots.length; i++) {
      slots[i].innerHTML = cardHTML(positionOf(slots[i]), isChina);
    }
  }

  function getCachedRegion() {
    try {
      var raw = localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      var obj = JSON.parse(raw);
      if (Date.now() - obj.ts > CACHE_TTL) { localStorage.removeItem(CACHE_KEY); return null; }
      return obj.isChina;
    } catch (e) { return null; }
  }
  function setCache(isChina) {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ isChina: isChina, ts: Date.now() })); } catch (e) {}
  }
  function fallbackDetect() {
    var tz = '', lang = '';
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
    try { lang = navigator.language || ''; } catch (e) {}
    var cnTz = ['Asia/Shanghai', 'Asia/Urumqi', 'Asia/Chongqing', 'Asia/Hong_Kong', 'Asia/Macau'];
    return cnTz.indexOf(tz) !== -1 || lang.indexOf('zh') === 0;
  }
  var apis = [
    'https://get.geojs.io/v1/ip/geo.json',
    'https://ipwho.is/',
    'https://ipapi.co/json/'
  ];
  function tryApi(idx) {
    if (idx >= apis.length) { var fb = fallbackDetect(); setCache(fb); return Promise.resolve(fb); }
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 5000);
    return fetch(apis[idx], { signal: controller.signal })
      .then(function (res) { clearTimeout(timer); if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); })
      .then(function (data) {
        if (data.country_code) { var r = data.country_code === 'CN'; setCache(r); return r; }
        throw new Error('no data');
      })
      .catch(function () { return tryApi(idx + 1); });
  }

  // ---- 广告拦截检测：诱饵元素 + 真实广告位可见性 ----
  function detectBlocker(callback) {
    var bait = document.createElement('div');
    bait.className = 'ad-banner adsbox ad-placement sponsor adsbygoogle';
    bait.setAttribute('data-ad-slot', '1');
    bait.innerHTML = '<span style="font-size:1px;">&nbsp;ad&nbsp;</span>';
    bait.style.cssText = 'position:absolute;left:-9999px;top:-9999px;width:10px;height:10px;';
    document.body.appendChild(bait);
    setTimeout(function () {
      var blocked = false;
      var style = window.getComputedStyle(bait);
      if (style.display === 'none' || style.visibility === 'hidden' || bait.offsetHeight === 0) blocked = true;
      if (bait.parentNode) bait.parentNode.removeChild(bait);
      callback(blocked);
    }, 600);
  }

  function showBlockerAppeal() {
    try { if (sessionStorage.getItem('blocker_appeal_dismissed')) return; } catch (e) {}
    var overlay = document.createElement('div');
    overlay.className = 'blocker-appeal-overlay';
    overlay.innerHTML =
      '<div class="blocker-appeal" role="dialog" aria-modal="true" aria-labelledby="blocker-appeal-title">' +
      '<h2 id="blocker-appeal-title">请支持我们的创作</h2>' +
      '<p>我们检测到您开启了广告拦截器。博客的服务器、域名与维护都需要费用，广告收入是坚持创作的重要支撑。</p>' +
      '<p>如果本站内容对您有帮助，请考虑将本站加入拦截器白名单。我们的广告不弹窗、不跳转、不干扰阅读。</p>' +
      '<div class="blocker-appeal-actions">' +
      '<button type="button" class="ad-cta ad-cta-secondary" data-appeal-close>我知道了</button>' +
      '<button type="button" class="ad-cta" data-appeal-close>我愿意支持</button>' +
      '</div></div>';
    document.body.appendChild(overlay);
    function close() {
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      try { sessionStorage.setItem('blocker_appeal_dismissed', '1'); } catch (e) {}
    }
    var btns = overlay.querySelectorAll('[data-appeal-close]');
    for (var i = 0; i < btns.length; i++) btns[i].addEventListener('click', close);
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
  }

  function init() {
    var cached = getCachedRegion();
    if (cached !== null) {
      renderCards(cached);
    } else {
      renderCards(fallbackDetect()); // 先按时区/语言渲染，避免空白，接口回来再校正
      tryApi(0).then(renderCards);
    }
    detectBlocker(function (blocked) { if (blocked) showBlockerAppeal(); });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
