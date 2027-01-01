---
title: SQLite 报 database is locked：WAL 模式和 busy_timeout 要一起配
date: 2027-01-01 09:15:00
categories: [服务器运维]
tags: [SQLite, WAL, 并发, 数据库, 运维]
description: SQLite 并发写报 locked 多半不是选型错了，而是默认回滚日志加零等待。讲清 WAL 的读写并发模型、busy_timeout、checkpoint 和它仍然不适合的场景。
keywords: SQLite WAL, database is locked, busy_timeout, journal_mode, 并发写入
---

小服务用 SQLite 存数据，平时好好的，流量一上来日志里开始刷 `database is locked`，于是有人得出结论"SQLite 不能并发，该换数据库了"。多数情况下结论下早了：默认配置本来就没给并发留余地，两个开关打开之后，单机中小并发完全够用。

## 默认模式为什么容易锁

SQLite 默认的回滚日志（rollback journal）模式下，写事务要拿排他锁，写的时候读者也进不来。更关键的是默认 `busy_timeout` 是 0：拿不到锁立刻报错，不等。于是两个请求同一毫秒写库，其中一个直接失败，看起来像"并发能力为零"，其实是"零等待"。

## 两个开关

```sql
PRAGMA journal_mode=WAL;
PRAGMA busy_timeout=5000;
PRAGMA synchronous=NORMAL;
```

WAL（Write-Ahead Logging）把写操作先追加到 `-wal` 文件，读者读主库加 WAL 的一致视图，读写可以同时进行；写者之间仍然串行，但排队而不是互斥报错。`busy_timeout=5000` 让拿不到写锁的连接最多等 5 秒再放弃，短事务排队基本都能等到。`synchronous=NORMAL` 在 WAL 下是官方推荐的平衡点：断电可能丢最后几个已提交事务，但不会损坏数据库；对账类数据不能丢的，把它改回 FULL，代价是每次提交多一次 fsync。

这三条我用 Python 的 sqlite3 实测过：文件库执行 `journal_mode=WAL` 返回 `wal`，`busy_timeout` 返回 5000。注意内存库（`:memory:`）开不了 WAL，返回的是 `memory`，别拿内存库测并发结论。

## 容易漏的细节

第一，`busy_timeout` 是连接级设置，每个新连接都要设，连接池里要在建连回调里统一加。`journal_mode=WAL` 是库级持久设置，设一次就行，但数据库文件旁边会多出 `-wal` 和 `-shm` 两个文件，备份时只拷 `.db` 主文件会丢掉 WAL 里还没合并的数据——要么用 `VACUUM INTO` 或官方 backup API 做一致备份，要么先 checkpoint 再拷。

第二，WAL 文件会长大。默认在 WAL 达到 1000 页时自动 checkpoint 把数据合并回主库；长读事务会挡住 checkpoint，WAL 就一直涨。监控时把 `-wal` 文件大小纳入指标，异常变大先查有没有没关的读事务。

第三，写事务要短。WAL 解决的是读写互斥，写写之间还是排队；一个写事务里夹着网络请求或大批量逐行提交，后面的写者全在 `busy_timeout` 里干等。批量写入包进一个事务，既快又缩短持锁时间。

## 什么时候真该换

多台机器要写同一个库、写并发持续几百 QPS 以上、或者需要细粒度权限和在线扩容，SQLite 就到边界了，它的设计前提就是单机嵌入。但单机服务、内部工具、边缘节点这类场景，先把 WAL 和 busy_timeout 配上再谈迁移，能省掉一次没必要的重构。

延伸阅读：

- [PostgreSQL shared_buffers 调优误区](https://blogs.yzy15.dpdns.org/postgresql-shared-buffers-tuning-myths/)
- [拆解 CSDN 的 RAG 水文套路](https://blogs.yzy15.dpdns.org/csdn-ai-water-rag-tutorial-reality/)
