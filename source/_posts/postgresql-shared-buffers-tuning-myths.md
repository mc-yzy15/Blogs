---
title: PostgreSQL shared_buffers 不是越大越好：小内存机器的调优顺序
date: 2026-12-29 09:30:00
categories:
  - 服务器运维
tags:
  - PostgreSQL
  - 数据库调优
  - LLM API
description: shared_buffers 调到内存的四分之一只是起点。本文讲清它和操作系统页缓存的双重缓存关系，以及小内存机器上先防 OOM、再谈性能的调优顺序。
keywords: PostgreSQL, shared_buffers, effective_cache_size, 数据库调优, OOM
---

网上搜 PostgreSQL 调优，十篇里有八篇第一句就是「把 shared_buffers 调到物理内存的 25%」。这句话本身没错，问题是很多人调完就结束了，甚至在 2GB 内存的容器里也照抄 25%，然后某天被 OOM Killer 杀掉还不知道为什么。

这篇讲三件事：shared_buffers 到底缓存什么、为什么它和操作系统页缓存是双重缓存、小内存机器上正确的调优顺序是什么。

## shared_buffers 缓存的是数据页，不是查询结果

PostgreSQL 把表和索引切成 8KB 的页。shared_buffers 是它自己的页缓存：读一行数据，先看页在不在 shared_buffers 里，不在才向操作系统要。默认值只有 128MB，这是为「能在任何机器上启动」准备的保守值，不是性能值。

关键点在于：PostgreSQL 不绕过操作系统。它向 OS 要页时，OS 自己的页缓存（page cache）里很可能已经有这页了。所以同一份数据经常同时存在于 shared_buffers 和 page cache 两处，这就是常说的双重缓存。

这解释了两个现象：

1. shared_buffers 从 128MB 调到 512MB，性能提升往往没有想象中大，因为之前「未命中」的大部分其实命中了 page cache，只是多了一次拷贝。
2. 把 shared_buffers 调得过大反而有害：它挤占 page cache 的空间，总的有效缓存反而变小；同时 checkpoint 时要刷的脏页更多，写入抖动更明显。

## effective_cache_size 只是个提示，不分配内存

另一个常被误解的参数是 effective_cache_size。它不分配任何内存，只是告诉查询规划器：「你可以假设操作系统缓存里大概有这么多数据。」规划器据此估算走索引的成本。

所以它的合理值是 shared_buffers 加上你估计的 page cache 可用量的总和。内存 8GB 的机器、shared_buffers 设 1GB 时，effective_cache_size 设 4~5GB 是常见的。把它设得太小，规划器会高估随机读的成本，倾向于全表扫描；设得太大，则可能选出实际跑起来很慢的索引计划。

配合它一起看的还有 random_page_cost。默认值 4.0 是机械硬盘时代的数字。SSD 上通常调到 1.1~1.5。但先确认你的盘真的是 SSD、且云盘的 IOPS 没有被限得很低，再动这个值；机械盘或限速盘上调低它只会让规划器做出错误选择。

## 小内存机器：先防 OOM，再谈性能

在容器里跑 PostgreSQL，最常见的事故不是慢，而是被杀。原因通常是只盯着 shared_buffers，忘了其他内存消费者：

- **work_mem 是每个操作一份，不是每个连接一份。** 一条带排序和哈希连接的查询可以同时用掉多份 work_mem。max_connections=100、work_mem=64MB 时，理论峰值是几 GB 级别。work_mem 宁可保守（4~16MB），需要大排序的报表查询用 `SET LOCAL work_mem` 单独放大。
- **maintenance_work_mem** 影响 VACUUM、CREATE INDEX，可以给得大方一些（256MB 量级），因为同时跑的维护操作少。
- **容器内存上限要留余量。** PostgreSQL 进程的实际占用 = shared_buffers + 各连接的 work_mem + 后台进程开销 + page cache 中属于它文件的部分（在 cgroup 统计里算作 file cache）。只看 `docker stats` 的数字会误判，因为它把 page cache 也算进去了。要判断是否接近 OOM，看 cgroup 的 anon 内存和 memory.peak、oom_kill 计数。

一个可落地的顺序是：

1. 先把容器内存上限调到不会被杀的水平，并确认峰值（memory.peak）有余量。
2. 再把 shared_buffers 从默认 128MB 提到容器内存的 20%~30% 左右，effective_cache_size 设为可用缓存的估计值。这一步需要重启，安排在低峰期，并和 wal_buffers（auto 即可）一起改。
3. reload 级别的参数（work_mem、autovacuum 相关、checkpoint_timeout、max_wal_size）可以先行用 `ALTER SYSTEM` + reload 生效，不需要重启。max_wal_size 改之前先量一下实际 WAL 生成速率，避免设得过小导致频繁 checkpoint。
4. 改完观察至少一个业务周期：缓存命中率（pg_stat_database 的 blks_hit / (blks_hit + blks_read)）、checkpoint 频率、慢查询日志。没有数据支撑的第二次调整，多半是玄学。

## 几个不要碰的开关

为了性能关掉 synchronous_commit、fsync 或 full_page_writes 的教程不少。它们换来的是断电或崩溃时的数据损坏风险。fsync 关闭后，操作系统崩溃可能让整个数据库文件系统不一致，恢复手段只剩备份。除非你明确知道自己在用可丢弃的数据（比如可重建的缓存库），否则不要动。synchronous_commit=off 相对温和（只丢最近几百毫秒的已提交事务，不损坏库），但也要业务能接受才行。

调优的目标从来不是把某个参数调到「推荐值」，而是让机器在不被杀的前提下，把闲置内存用在真正热的数据上。先量、再改、改完再量，比抄参数表有用得多。

## 相关阅读

- [LLM 前缀缓存实战：把提示词排对顺序，输入成本能砍掉一大半](https://blogs.yzy15.dpdns.org/llm-prompt-cache-prefix-design/)
- [LLM API 网关的限流与重试](https://blogs.yzy15.dpdns.org/llm-api-gateway-rate-limit-retry/)
