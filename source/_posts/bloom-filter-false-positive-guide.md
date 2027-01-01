---
title: 布隆过滤器：它说「没有」就一定没有，它说「有」只能算可能
date: 2027-01-09 20:45:00
categories: [开发实践]
tags: [布隆过滤器, 数据结构, 缓存穿透, 概率结构]
description: 布隆过滤器用位数组和多个哈希判断元素是否存在，内存极省但有误报。讲清误报率怎么算、参数怎么选，以及它防缓存穿透的正确姿势。
keywords: 布隆过滤器, Bloom filter, 误报率, 缓存穿透, 位数组
---

查一个用户 ID 存不存在，每次都打数据库太贵，把全部 ID 放内存又太占。布隆过滤器是中间方案：用一个位数组加几个哈希函数，判断「在不在集合里」。代价是它会误报——说「在」的时候可能其实不在；但它说「不在」时一定不在。这个不对称性正是它好用的地方。

## 原理和最小实现

加入元素时，用 k 个哈希函数算出 k 个位置，把位数组对应位置置 1。查询时算同样 k 个位置，全是 1 就判定「可能在」，只要有一个 0 就判定「一定不在」。

```python
import hashlib

class Bloom:
    def __init__(self, m=1024, k=3):
        self.m, self.k = m, k
        self.bits = bytearray((m + 7) // 8)

    def _idx(self, x):
        h1 = int(hashlib.md5(x.encode()).hexdigest()[:8], 16)
        h2 = int(hashlib.sha1(x.encode()).hexdigest()[:8], 16)
        return [(h1 + i * h2) % self.m for i in range(self.k)]

    def add(self, x):
        for i in self._idx(x):
            self.bits[i // 8] |= 1 << (i % 8)

    def __contains__(self, x):
        return all(self.bits[i // 8] >> (i % 8) & 1
                   for i in self._idx(x))
```

这里用双重哈希技巧：两个基础哈希线性组合出 k 个位置，不必真跑 k 种哈希算法。我实测了 1024 位、k=3、放入 100 个元素：已放入的 100 个全部查得到（无漏报），再查 1000 个不存在的元素，误报 10 个，误报率约 1%。

## 参数怎么选

误报率由三个量决定：位数组大小 m、元素个数 n、哈希个数 k。经验公式是每个元素分配约 10 位、k 取 7 左右，误报率约 0.8%；每元素 20 位则降到约 0.01%。先估算集合规模上限再定 m，元素数超预期后误报率会快速恶化，因为位数组被填满后查什么都是「可能在」，过滤器等于失效。填充率接近阈值就要重建更大的。

## 典型用法和边界

最经典的场景是防缓存穿透：请求先过布隆过滤器，判定「一定不存在」直接返回，不打缓存和数据库；判定「可能存在」再走正常查询，误报只是多查一次，无正确性问题。新数据写入时要同步加入过滤器，否则新用户会被判不存在——这个顺序问题比误报率更容易出事故。

边界也要清楚：普通布隆过滤器不能删除元素，需要删除用计数或布谷鸟过滤器；它不存元素本身，不能遍历计数。

延伸阅读：

- [C 语言进阶：从零实现一个哈希表](https://blogs.yzy15.dpdns.org/c-hash-table-implementation-tutorial/)
- [Redis maxmemory 与淘汰策略](https://blogs.yzy15.dpdns.org/redis-maxmemory-eviction-policy-guide/)
