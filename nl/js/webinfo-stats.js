(function () {
    'use strict';

    // PV/UV 只显示不蒜子返回的真实值，不做任何加数/偏移。
    // 不蒜子脚本把数值写进 #busuanzi_value_site_pv / _uv，
    // 这里观察到数值后格式化显示，并广播给统计页。
    // 若 10 秒内不蒜子没返回，回退到上次采集的 views.json 真实值。
    function initWebinfoStats() {
        var pvElement = document.getElementById('busuanzi_value_site_pv');
        var uvElement = document.getElementById('busuanzi_value_site_uv');
        if (!pvElement && !uvElement) return;

        var rawPv = null;
        var rawUv = null;
        var observers = [];
        var timeoutId = null;

        function cleanup() {
            observers.forEach(function (o) { o.disconnect(); });
            observers = [];
            if (timeoutId) clearTimeout(timeoutId);
        }

        function dispatch() {
            document.dispatchEvent(new CustomEvent('busuanzi-stats-ready', {
                detail: { pv: rawPv || 0, uv: rawUv || 0 }
            }));
        }

        function readValue(element) {
            if (!element) return null;
            var value = parseInt(element.textContent.replace(/,/g, '').trim(), 10);
            return (!isNaN(value) && value > 0) ? value : null;
        }

        function check() {
            if (rawPv === null) {
                rawPv = readValue(pvElement);
                if (rawPv !== null && pvElement) {
                    pvElement.textContent = rawPv.toLocaleString();
                }
            }
            if (rawUv === null) {
                rawUv = readValue(uvElement);
                if (rawUv !== null && uvElement) {
                    uvElement.textContent = rawUv.toLocaleString();
                }
            }
            var pvDone = !pvElement || rawPv !== null;
            var uvDone = !uvElement || rawUv !== null;
            if (pvDone && uvDone) {
                cleanup();
                dispatch();
            }
        }

        [pvElement, uvElement].forEach(function (element) {
            if (!element) return;
            var observer = new MutationObserver(check);
            observer.observe(element, { childList: true, characterData: true, subtree: true });
            observers.push(observer);
        });

        check();

        timeoutId = setTimeout(function () {
            cleanup();
            fetch('/stats/views.json')
                .then(function (r) { return r.json(); })
                .catch(function () { return { total: { pv: 0, uv: 0 } }; })
                .then(function (views) {
                    if (rawPv === null) {
                        rawPv = (views.total && views.total.pv) || 0;
                        if (pvElement) pvElement.textContent = rawPv.toLocaleString();
                    }
                    if (rawUv === null) {
                        rawUv = (views.total && views.total.uv) || 0;
                        if (uvElement) uvElement.textContent = rawUv.toLocaleString();
                    }
                    dispatch();
                });
        }, 10000);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initWebinfoStats);
    } else {
        initWebinfoStats();
    }
})();
