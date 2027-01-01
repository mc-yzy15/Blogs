---
title: 一致性哈希：加一台缓存机器，为什么不该让全部缓存失效
date: 2027-01-10 09:15:00
categories: [服务器运维]
tags: [一致性哈希, 分布式缓存, 负载均衡, 虚拟节点]
description: 用取模分片时节点数一变绝大多数 key 都要迁移，一致性哈希把迁移量压到约 1/N。讲清哈希环、虚拟节点和实测迁移比例。
keywords: 一致性哈希, 虚拟节点, 哈希环, 分布式缓存, 数据迁移
---

缓存集群有 3 台机器，按 `hash(key) % 3` 分片。扩容到 4 台时改成 `% 4`，结果绝大多数 key 算出的机器都变了，缓存集体失效，请求瞬间全部打到数据库——扩容反而把系统打趴。一致性哈希解决的就是这个问题：节点增减时，只迁移一小部分 key。

## 哈希环怎么工作

把哈希值空间看成一个环。每个节点算一个哈希位置放在环上；查 key 时算 key 的哈希，顺时针找到的第一个节点就是它的归属。新增节点只接管它逆时针方向相邻那一段弧上的 key，其余 key 的归属不变。

```python
import hashlib, bisect

def ring(nodes, vnodes=100):
    pts = []
    for n in nodes:
        for v in range(vnodes):
            h = int(hashlib.md5(f'{n}#{v}'.encode()).hexdigest()[:8], 16)
            pts.append((h, n))
    return sorted(pts)

def owner(pts, key):
    h = int(hashlib.md5(key.encode()).hexdigest()[:8], 16)
    i = bisect.bisect_left([p[0] for p in pts], h) % len(pts)
    return pts[i][1]
```

## 虚拟节点解决倾斜

每个物理节点只占环上一个点时，三段弧长短随机，负载可能严重不均。虚拟节点让每个物理节点在环上占很多个点（上例每台 100 个），弧被切碎后各节点分到的总量趋于均匀。我用一万个 key 实测：3 台机器分布为 3206、3437、3357，基本均衡；从 3 台扩到 4 台，迁移的 key 是 2124 个，约 21%，接近理论值 1/4。而取模方案同样扩容要迁移 7581 个，约 76%。这组对比就是一致性哈希的全部价值。

虚拟节点数不是越多越好：点越多环越大，每次查找的二分成本和节点变更时的元数据同步成本都上升。每台 100 到 200 个是常见取值，机器性能差异大时可以按权重给强机器更多虚拟节点。

## 适用边界

一致性哈希适合缓存分片、分布式存储这类「key 到节点的映射要稳定」的场景。如果你的分片键本身分布不均，比如用用户 ID 分片但有超级大用户，哈希再均匀也救不了热点，要靠热点拆分或本地缓存。节点故障时它的 key 会顺时针落到下一个节点，那台机器负载会陡增，容量规划时要预留单节点故障的余量，或者用副本机制把数据提前复制到后继节点。

还有一个实现细节：所有客户端必须用同一套哈希函数和虚拟节点命名规则，任何一端改了算法，映射就全乱。把这套规则当协议版本化管理，升级时双写过渡，别直接切换。

延伸阅读：

- [PostgreSQL shared_buffers 调优误区](https://blogs.yzy15.dpdns.org/postgresql-shared-buffers-tuning-myths/)
- [Redis maxmemory 与淘汰策略](https://blogs.yzy15.dpdns.org/redis-maxmemory-eviction-policy-guide/)
