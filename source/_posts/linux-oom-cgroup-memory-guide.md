---
title: 容器被 OOM 杀掉却查不到：先分清 cgroup 限额和整机内存不足
date: 2026-12-31 09:15:00
categories: [服务器运维]
tags: [Linux, OOM, cgroup, 容器, 内存]
description: 进程无声消失、宿主机内存却还剩很多，多半是 cgroup 限额触发的 OOM。讲清两种 OOM 的区别、去哪看计数、以及限额该怎么定。
keywords: Linux OOM, cgroup memory.max, memory.events, 容器内存限额, OOMKilled
---

服务半夜重启，日志最后一行什么都没留下，监控上宿主机内存还剩一半。这种“无声消失”十有八九是 OOM，但 OOM 分两种，查错地方就会得出“内存明明够”的错误结论。

## 两种 OOM，触发条件完全不同

第一种是整机 OOM：物理内存加 swap 全部耗尽，内核按 oom_score 挑一个进程杀掉，`dmesg` 里会有完整的 `Out of memory: Killed process` 记录，附带当时所有进程的内存清单。

第二种是 cgroup OOM：容器或 systemd 服务设了内存上限，这个组内的用量撞到上限，内核只在这个组里挑进程杀。宿主机总内存可能只用了 30%，但对这个容器来说已经“没内存了”。Docker 的 `--memory`、Compose 的 `mem_limit`、systemd 的 `MemoryMax=` 都是在设这个上限。Kubernetes 里 Pod 显示 `OOMKilled`、退出码 137，通常就是这一类。

## 去哪看证据

cgroup v2 下，每个组在 `/sys/fs/cgroup/` 有对应目录，三个文件最有用：

- `memory.max`：硬上限，`max` 表示不限；
- `memory.current`：当前用量，注意它包含 page cache，不是纯进程内存；
- `memory.events`：事件计数，其中的 `oom_kill` 是这个组里发生过几次 OOM 杀进程，`max` 是撞上限的次数。

一个最小的自查脚本（已实测，读不到的文件会显示 None，比如某些环境只挂了部分文件）：

```python
import pathlib

def read(p):
    try:
        return pathlib.Path(p).read_text().strip()
    except OSError:
        return None

for name in ("memory.max", "memory.current", "memory.events", "memory.pressure"):
    print(name, read(f"/sys/fs/cgroup/{name}"))
```

`memory.pressure` 是 PSI 压力指标，`some avg10` 表示最近 10 秒里有任务因内存等待的时间占比。它持续大于 0，说明这个组已经在频繁回收页面，离撞上限不远，比只看用量百分比更早报警。

## 三个常见误判

第一，把 `memory.current` 当进程内存。它包含文件缓存，数据库、日志密集型服务这个数字天然偏大。想看真实匿名内存，要读 `memory.stat` 里的 `anon` 一行。很多“容器内存占用 90%”的告警，其实大半是可回收的缓存。

第二，只调大限额不查泄漏。`oom_kill` 计数隔几天涨一次、每次都在业务高峰，先看进程 RSS 的长期趋势：单调爬升是泄漏，阶梯式上涨多半是缓存无上限。调大限额只是把爆炸推迟。

第三，限额设得比应用自己的缓存还小。比如给 JVM 容器 512MB，却没给堆设上限，JVM 按宿主机内存算出几个 GB 的堆，必然被杀。应用层内存参数（堆大小、连接池、缓存上限）必须和 cgroup 限额对齐，预留至少 20% 给堆外内存和系统开销。

## 限额怎么定才合理

先不限额跑一个完整业务周期，记录 `memory.peak`（cgroup v2 有这个文件，记录历史峰值）和 `anon` 的峰值，再按峰值的 1.3 到 1.5 倍设 `memory.max`，同时设一个稍低的 `memory.high` 做软限：超过 soft limit 时内核先回收、限速，而不是直接杀进程，给你留出观察和告警的时间。最后把 `memory.events` 的 `oom_kill` 计数接入监控，涨了就告警——OOM 应该是被监控到的事件，而不是靠用户投诉发现的事故。

延伸阅读：

- [PostgreSQL shared_buffers 不是越大越好](https://blogs.yzy15.dpdns.org/postgresql-shared-buffers-tuning-myths/)
- [Redis maxmemory 与淘汰策略怎么选](https://blogs.yzy15.dpdns.org/redis-maxmemory-eviction-policy-guide/)
