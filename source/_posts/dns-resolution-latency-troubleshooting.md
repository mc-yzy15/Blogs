---
title: 接口偶尔慢 5 秒：先查 DNS 解析，别急着优化业务代码
date: 2027-01-15 14:30:00
categories: [服务器运维]
tags: [DNS, 延迟排查, dig, 网络]
description: 偶发慢请求常见元凶是 DNS 解析超时重试。讲清怎么用 dig 和程序内计时把解析耗时单独量出来，以及缓存、超时和解析器配置三个修复方向。
keywords: DNS解析慢, dig, 解析超时, nsswitch, 偶发延迟
---

监控里接口 P99 偶尔飙到 5 秒，业务代码查了个遍没问题，下游也说自己很快。这种"整秒级"的偶发延迟，第一个要怀疑的不是代码，是 DNS。解析器默认超时往往是 5 秒，一次解析失败重试，延迟正好多出一个整 5 秒，和业务逻辑毫无关系。

## 先把解析耗时单独量出来

别猜，量。用 dig 看单次解析时间和应答来源：

```bash
dig example.com
# 看输出末尾的 Query time 和 SERVER 行
dig +trace example.com   # 需要时看完整递归链
```

程序内则把解析和连接分开计时。Python 里这样测：

```python
import socket, time, statistics
ts = []
for _ in range(5):
    t = time.perf_counter()
    socket.getaddrinfo("localhost", 80)
    ts.append((time.perf_counter() - t) * 1000)
print([round(x, 2) for x in ts], "median", round(statistics.median(ts), 2))
# 本地实测: 首测约 2.47ms, 之后约 0.13ms, 中位数 0.17ms
```

注意首测和后续的差距：有缓存时解析几乎免费，慢的全是缓存失效或解析器无响应那几次。所以排查要看分布和最大值，只看平均会被大量命中缓存的请求稀释掉。

## 三个常见病因

第一，`/etc/resolv.conf` 里配了已失效的 nameserver。解析器会先等它超时，再试下一个，每次冷解析都白等几秒。检查配置里的服务器是否都还活着，删掉死的。

第二，search 域和 ndots 配置不当。短域名会被拼上多个搜索后缀逐个尝试，失败的尝试全是等待。容器环境尤其常见，ndots 默认值在某些编排系统里是 5，意味着几乎所有域名都要先走搜索域。用全限定域名（带结尾点）或调低 ndots 能直接消除这段浪费。

第三，应用层没有解析缓存，每次请求都重新解析，且连接池也没复用。语言运行时通常有自己的 DNS 缓存策略，Java 的 networkaddress.cache.ttl、Go 的解析器行为都和系统不同，查自己栈的默认值，别假设它缓存了。

## 修复顺序

先删死 nameserver、修 ndots 这类配置问题，零成本。再给应用加解析缓存或连接复用，让解析从热路径上消失。最后才是自建本地缓存解析器（如 dnsmasq 做转发缓存），它有效但多一个要维护的组件，放在最后。

## 小结

整秒级偶发延迟先怀疑 DNS 超时重试。用 dig 和分段计时把解析耗时量出来，看最大值不看平均，配置问题优先于加组件。

延伸阅读：

- [连接报 Cannot assign requested address：TIME_WAIT 耗光临时端口](https://blogs.yzy15.dpdns.org/tcp-time-wait-ephemeral-port-exhaustion/)
- [Nginx 代理超时调优](https://blogs.yzy15.dpdns.org/nginx-proxy-timeout-tuning-guide/)
