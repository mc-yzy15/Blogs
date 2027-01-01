---
title: Python 内存越跑越大：用 tracemalloc 快照对比定位泄漏行
date: 2027-01-08 14:30:00
categories: [后端开发]
tags: [Python, 内存泄漏, tracemalloc, 性能排查]
description: Python 服务内存只涨不落，别靠猜。用标准库 tracemalloc 做两次快照对比，直接定位哪一行代码在持续分配内存，附本地实测结果。
keywords: Python内存泄漏, tracemalloc, 快照对比, 内存排查
---

Python 服务跑几天内存翻倍，重启就好。先分清两种情况：内存涨到某个水位后稳定，多半是缓存或内存池的正常行为；持续单调上涨不回落，才是泄漏。确认是泄漏后，标准库的 tracemalloc 能直接告诉你哪一行在分配。

## 快照对比的基本用法

```python
import tracemalloc
tracemalloc.start()
s1 = tracemalloc.take_snapshot()
data = [bytearray(1024) for _ in range(1000)]  # 模拟泄漏分配
s2 = tracemalloc.take_snapshot()
print(s2.compare_to(s1, "lineno")[0])
```

本地实测输出指向分配那一行：大小增加约 1064 KiB、对象数增加 2001，和代码里分配 1000 个 1KiB 的 bytearray 对得上。真实排查时，把两次快照隔开一段时间（比如跑完一轮业务流量），对比结果按增量排序，排第一的那一行就是重点嫌疑。

## 常见泄漏来源

第一，全局缓存无上限：字典或列表只进不出，key 是用户 ID、请求 ID 这种不断新增的值。用带上限的缓存，或者明确过期策略。第二，事件监听和回调注册了不注销，对象被引用着回收不掉。第三，循环引用加了 `__del__`，在老版本里会让对象进垃圾桶；现代 Python 能处理多数情况，但引用链太长时回收也慢。第四，把大结果集全量载入内存再处理，峰值高且不释放给操作系统——Python 释放的内存不一定还给系统，进程 RSS 看着不降，未必是泄漏，要结合对象计数判断。

## 排查顺序

先在测试环境复现：开 tracemalloc，压一轮流量，对比快照。定位到行之后看那行分配的对象被谁持有，修持有关系，而不是急着加手动回收。生产环境常开 tracemalloc 有性能开销，一般做法是预留开关，出问题时动态打开采样。

最后把进程内存和对象数纳入监控告警，泄漏在涨到危险水位前就被发现，而不是等 OOM 来通知。

延伸阅读：

- [Linux OOM 与 cgroup 内存](https://blogs.yzy15.dpdns.org/linux-oom-cgroup-memory-guide/)
- [Redis maxmemory 淘汰策略](https://blogs.yzy15.dpdns.org/redis-maxmemory-eviction-policy-guide/)
