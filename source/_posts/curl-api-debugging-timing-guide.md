---
title: curl 调试 API：用时间分解定位慢在哪一段
date: 2027-01-06 09:15:00
categories: [开发工具]
tags: [curl, API 调试, 性能排查]
description: 接口慢，是 DNS、建连、TLS 还是服务端处理？curl 的 -w 时间分解一次说清，附常用调试组合。
keywords: curl 调试, curl -w, time_starttransfer, API 慢排查
---

「接口慢」是最没信息量的反馈。慢在 DNS 解析、TCP 建连、TLS 握手，还是服务端处理？`curl` 的 `-w` 参数能把一次请求的时间拆开打印，定位方向立刻清晰。

## 时间分解一条命令

```bash
curl -s -o /dev/null -w 'code=%{http_code} dns=%{time_namelookup}s connect=%{time_connect}s tls=%{time_appconnect}s ttfb=%{time_starttransfer}s total=%{time_total}s\n' https://example.com/api/health
```

几个字段都是从请求开始累计的时间点，相减即得各段耗时：`time_namelookup` 是 DNS 完成时刻，`time_connect` 是 TCP 建连完成，`time_appconnect` 是 TLS 握手完成，`time_starttransfer` 是收到第一个字节（TTFB），`time_total` 是全部完成。本地已实测（curl 8.5.0，对本地 HTTP 服务）：

```bash
curl -s -o /dev/null -w 'code=%{http_code} ttfb=%{time_starttransfer}s total=%{time_total}s\n' http://127.0.0.1:18099/
# code=200 ttfb=0.001718s total=0.001810s
```

判读方法：如果 ttfb 远大于 tls 完成时刻，慢在服务端处理或排队；如果 connect 段就很长，看网络和防火墙；DNS 段长则查解析配置；total 远大于 ttfb 说明响应体大或带宽小。反向代理层面的超时调优可参考站内文章 [Nginx 代理超时调优指南](https://blogs.yzy15.dpdns.org/nginx-proxy-timeout-tuning-guide/)。

## 常用调试组合

看响应头用 `-i`，只看头用 `-I`；带 JSON 请求体用 `-H 'Content-Type: application/json' -d '{"k":"v"}'`，注意 `-d` 默认就是 POST；排查重定向链用 `-L -v` 看每一跳；怀疑缓存时加 `-H 'Cache-Control: no-cache'` 对比。需要保存现场时用 `--trace-ascii trace.log` 记录完整收发，比截图有用得多。

## 两个注意点

第一，单次测量不代表整体，至少跑五次看分布，第一次常含 DNS 和连接冷启动。第二，`-w` 里的变量在不同 curl 版本支持情况略有差异，脚本里用之前先在本机验证一遍。把时间分解养成习惯，「接口慢」就能变成「TTFB 2.3 秒，服务端处理占大头」这种能直接派活的结论。

## 从单次测量到可信结论

单次 curl 只能看个大概，要下结论得测多次并控制变量。简单做法是循环跑十次，把每次的 ttfb 和 total 打出来看分布：偶尔一次尖峰和每次都慢是两种完全不同的问题，前者查抖动和冷启动，后者查稳定瓶颈。对比时一次只改一个变量：直连源站和走代理各测一组、带缓存头和不带各测一组、内网和公网各测一组，差异出现在哪一段，问题就在哪一段。请求失败时用 `--fail-with-body` 让 HTTP 错误码反映到退出码同时保留响应体，写进脚本做健康检查很方便；配合 `--retry 3 --retry-delay 2` 可以区分偶发抖动和持续故障，但注意重试会掩盖真实错误率，排查阶段先关掉。需要复现浏览器行为时，把浏览器开发者工具里复制的请求头原样带上，排除「curl 正常、浏览器异常」这类由请求头差异引起的乌龙。把测量方法固定下来，接口慢的讨论就能从感觉之争变成数字之争：哪一段慢、慢多少、改完降了多少，一目了然。

把这套方法沉淀成团队习惯，收益会持续放大：提单时附上时间分解输出，值班排查时先分段再深入，优化完成后用同一命令复测对比。很多「感觉变快了」的争论，其实只需要前后两组数字就能定论。工具本身并不复杂，难的是每次都按同一种方法测量、记录和对比。把命令存成别名或脚本，测量成本降到几秒钟，数据化排查自然就成了默认动作，而不是故障升级后才想起的手段。

延伸阅读：

- [TCP TIME_WAIT 与临时端口耗尽](https://blogs.yzy15.dpdns.org/tcp-time-wait-ephemeral-port-exhaustion/)
