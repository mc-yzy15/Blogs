---
title: 限流为什么用令牌桶：允许突发，又守住平均速率
date: 2027-01-16 20:45:00
categories: [编程教程]
tags: [限流, 令牌桶, 算法, 后端]
description: 固定窗口限流有边界突刺问题，漏桶又太严格。令牌桶用两个参数同时控制平均速率和突发上限，给出可直接用的实现和实测行为。
keywords: 令牌桶, 限流算法, 固定窗口, 漏桶, rate limiting
---

接口限流最简单的实现是固定窗口计数：一分钟最多 100 次。但窗口边界有个漏洞：第 59 秒打满 100 次，第 61 秒新窗口再打 100 次，两秒内实际通过了 200 次。下游按 100 次每分钟做的容量规划，被边界突刺直接打穿。

## 令牌桶的思路

令牌桶把限流拆成两个参数：令牌以固定速率 r 往桶里放，桶容量是 c。请求来时桶里有令牌就取走放行，没有就拒绝（或排队）。平均速率被 r 守住，突发上限被 c 守住：平时攒下的令牌允许短时爆发，但爆发总量不超过桶容量。

实现不需要定时器，用时间差惰性补令牌：

```python
class Bucket:
    def __init__(self, rate, cap):
        self.rate, self.cap = rate, cap
        self.tokens, self.last = cap, 0.0
    def allow(self, now):
        self.tokens = min(self.cap, self.tokens + (now - self.last) * self.rate)
        self.last = now
        if self.tokens >= 1:
            self.tokens -= 1
            return True
        return False

b = Bucket(rate=2, cap=3)  # 每秒补 2 个, 最多攒 3 个
print([b.allow(t) for t in [0, 0, 0, 0, 0.5, 0.5, 1.5]])
# 实测: [True, True, True, False, True, False, True]
```

读一下实测结果：t=0 时桶满 3 个，前三个请求放行、第四个拒绝；0.5 秒后补了 1 个，放行一个再拒绝；1.5 秒时又攒够了。行为完全符合预期。

## 参数怎么定

rate 按下游能承受的持续速率定，cap 按能承受的瞬时突发定。cap 等于 rate 意味着不允许超过一秒的突发，cap 是 rate 的几倍就允许几秒的量一次涌入。保护数据库的限流 cap 宜小，保护用户体验的接口限流 cap 可以大些，让正常用户的连点不被误杀。

## 分布式场景的注意点

单机令牌桶好实现，多机共享一个限额就要把桶放进 Redis 这类共享存储，用 Lua 脚本保证补令牌和扣令牌的原子性，否则并发下会超发。时钟也要统一，用存储端时间而不是各机器本地时间，避免时钟漂移让某个节点多放行。被拒绝时返回 429 并带 Retry-After，告诉客户端多久后重试，比让客户端盲目重试友好得多。

## 小结

固定窗口输在边界，令牌桶用速率加容量两个参数同时管住平均和突发。单机惰性补令牌即可，分布式上 Redis 原子脚本，拒绝时给 Retry-After。

延伸阅读：

- [C 语言实现环形缓冲区](https://blogs.yzy15.dpdns.org/c-ring-buffer-implementation-tutorial/)
- [Redis maxmemory 与淘汰策略](https://blogs.yzy15.dpdns.org/redis-maxmemory-eviction-policy-guide/)
