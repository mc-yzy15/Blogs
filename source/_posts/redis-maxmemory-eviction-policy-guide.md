---
title: Redis maxmemory 与淘汰策略怎么选：先分清你存的是缓存还是数据
date: 2026-12-29 14:00:00
categories:
  - 服务器运维
tags:
  - Redis
  - 缓存
  - 数据库调优
description: maxmemory=0 加 noeviction 是很多 Redis 实例的默认状态，也是内存涨满后直接报错的元凶。本文按数据用途给出淘汰策略的选择方法。
keywords: Redis, maxmemory, 淘汰策略, allkeys-lru, noeviction
---

很多 Redis 实例从上线到出事，配置就没动过：maxmemory=0（不限制），maxmemory-policy=noeviction。平时没事，某天内存涨到容器上限，写命令开始返回 OOM 错误，应用层一片报错，排查半天才发现是缓存把自己撑死了。

问题不在 Redis，而在于没人回答过一个问题：这个实例里存的到底是缓存，还是数据？淘汰策略的答案完全取决于这一点。

## 先分类：四种典型用途

**纯缓存**（查不到就回源数据库）：淘汰随便来，allkeys-lru 或 allkeys-lfu 都行，区别只是按最近使用还是按访问频率。热点分布均匀选 LRU，长尾热点明显选 LFU。关键是必须设 maxmemory 并留出余量，比如容器给 256MB，maxmemory 设 192MB，剩下留给碎片和复制缓冲区。

**带 TTL 的会话/验证码**：这类数据有过期时间，用 volatile-lru 或 volatile-ttl，在设了过期时间的键里淘汰。但注意：如果有些键忘了设 TTL，它们永远不会被 volatile 策略淘汰，内存照样涨。写入时强制带过期时间是前提。

**队列/任务数据**（丢了就真的丢了）：noeviction 是对的，宁可写入报错也不能悄悄丢任务。但这时必须配监控告警，在内存到 70% 时就通知人，而不是等报错。持久化也要打开，至少 AOF everysec，否则重启即全丢。

**分布式锁/限流计数**：量小但不能乱丢。noeviction 加足够的内存余量，锁键本身带过期时间。被淘汰的锁等于锁失效，可能出现并发重复执行，比报错更难查。

一个实例混着多种用途是最麻烦的。能拆就拆：缓存一个实例、队列一个实例，各自的策略和持久化互不干扰。拆不了，就按最不能丢的那类数据定策略，并接受缓存命中率受损。

## 几个常见的误判

**内存碎片率很高，是不是要重启？** 看 used_memory 和 used_memory_rss。碎片率 = rss / used。实例只用了 2.5MB 时，碎片率 4.6 看起来吓人，其实绝对值只有十几 MB，纯属基数太小的假警报。真正要处理的是 used 上百 MB、碎片率持续 1.5 以上的情况，可以开 activedefrag，或者安排低峰重启。

**命中率低，是内存不够吗？** 不一定。keyspace_hits / (hits + misses) 低，可能是缓存键设计有问题：比如每次请求都带随机参数拼进键名，永远命中不了；或者缓存了大量只读一次的数据。先看淘汰计数 evicted_keys：如果几乎没发生淘汰而命中率低，那就是写入模式的问题，加内存没用。

**maxmemory 设了却还是 OOM？** 检查三处：一是 maxmemory 设得太贴容器上限，碎片和客户端输出缓冲区把剩余空间吃完了；二是有人用 CONFIG SET 改了运行参数但没写回配置文件/compose，重启后打回原形；三是持久化 fork 时的写时拷贝（COW），数据量大且写入频繁时内存可能短时翻倍。

## 落地检查清单

1. `INFO memory` 看 used_memory、maxmemory、碎片率；`INFO stats` 看命中率和 evicted_keys。
2. 确认这个实例的用途分类，按上文选策略；缓存类立刻补上 maxmemory。
3. 用 CONFIG SET 先在线生效验证，再把同样的值写回启动配置，避免重启丢失。
4. 给内存使用率和 evicted_keys 加告警。淘汰开始发生不一定是坏事（缓存类很正常），但突然加速通常意味着流量或键设计出了问题。

Redis 的内存管理其实很诚实：你给它上限和规则，它就照办。事故大多来自「没给上限，也没给规则」。先分类、再设限、最后监控，这个顺序别反。

## 相关阅读

- [拆解 CSDN 的 RAG 水文套路，再给你一套能验证的最小知识库方案](https://blogs.yzy15.dpdns.org/csdn-ai-water-rag-tutorial-reality/)
- [Agent 记忆系统怎么设计](https://blogs.yzy15.dpdns.org/agent-memory-design/)
