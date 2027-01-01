---
title: 防抖和节流别再混用：搜索框要防抖，滚动监听要节流
date: 2027-01-10 20:45:00
categories: [开发实践]
tags: [防抖, 节流, 前端性能, JavaScript]
description: 防抖等停下来才执行，节流保证固定频率执行。用搜索联想和滚动监听两个场景讲清区别、实现和 leading/trailing 选项怎么选。
keywords: 防抖, 节流, debounce, throttle, 前端优化
---

防抖（debounce）和节流（throttle）都是限制函数执行频率，混用的结果是：搜索框用了节流，用户打字过程中请求发个不停；滚动监听用了防抖，用户一直滚页面就不更新。用对的前提是分清一句话：防抖等你停下来才执行，节流保证每隔一段时间执行一次。

## 两个最小实现

```javascript
function debounce(fn, wait) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), wait);
  };
}

function throttle(fn, interval) {
  let last = 0;
  return (...args) => {
    const now = Date.now();
    if (now - last >= interval) {
      last = now;
      fn(...args);
    }
  };
}
```

我用 Node 实测了同一串连续调用 `a`、`ab`、`abc`：节流版立刻执行了第一次的 `a`，防抖版只在停顿后执行了最后一次的 `abc`，输出正是 `thr:a,deb:abc`。这就是两者的本质差异：节流保留过程，防抖只留结果。

## 场景对号入座

搜索联想、输入校验、窗口 resize 结束后的重排，用防抖——中间状态没价值，只关心最终值，等待时间取 200 到 400 毫秒，太短省不了请求，太长用户觉得迟钝。滚动位置监听、上报埋点、拖拽过程中的位置更新、按钮防重复点击的限频，用节流——过程本身有价值，但不需要每个事件都处理，间隔取 100 到 200 毫秒或按帧对齐。

## 容易漏的选项

防抖有 leading 模式：第一次立刻执行，后续在等待期内忽略，适合按钮点击这种「先响应、再防重复」的场景。节流有 trailing 问题：上面这个简单实现会丢掉间隔内的最后一次调用，滚动停止时的最终位置可能没被处理；需要保证最后状态时，要在间隔结束时补执行一次。成熟库（如 lodash）的 debounce 和 throttle 都提供 leading/trailing 开关，自己写之前先想清楚要不要补最后一次。

还有一个清理问题：组件卸载时要取消防抖的定时器，否则回调会在组件销毁后执行，轻则报错重则内存泄漏。把取消函数挂在返回的函数上，卸载时调用。服务端同样有防抖思想：配置变更的合并通知、文件监听的批量处理，本质都是「等停下来再做」，理解了前端这个版本，后端场景自然能迁移。

延伸阅读：

- [C 语言实现环形缓冲区](https://blogs.yzy15.dpdns.org/c-ring-buffer-implementation-tutorial/)
- [LLM 前缀缓存实战：把提示词排对顺序](https://blogs.yzy15.dpdns.org/llm-prompt-cache-prefix-design/)
