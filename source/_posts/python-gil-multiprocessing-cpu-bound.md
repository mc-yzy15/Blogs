---
title: Python 多线程跑不满 CPU：GIL 之下计算密集任务该用多进程
date: 2027-01-16 14:30:00
categories: [编程教程]
tags: [Python, GIL, 多进程, 多线程, 性能]
description: 开了 4 个线程做计算，CPU 只用满一个核，这是 GIL 的经典表现。实测线程池与进程池的差距，并讲清 IO 密集和计算密集分别该选什么。
keywords: Python GIL, 多进程, 多线程, 计算密集, ProcessPoolExecutor
---

写了个批量计算脚本，开 4 个线程想加速，结果耗时几乎没变，CPU 占用还卡在一个核。不是代码写错了，是撞上了 GIL：CPython 的全局解释器锁保证同一时刻只有一个线程在执行字节码，纯 Python 计算开再多线程也并行不起来。

## 实测差距

同一个纯计算任务跑 4 份，分别用线程池和进程池：

```python
from concurrent.futures import ThreadPoolExecutor, ProcessPoolExecutor
import time

def cpu(n):
    s = 0
    for i in range(n):
        s += i * i
    return s

for name, Ex in [("thread", ThreadPoolExecutor), ("process", ProcessPoolExecutor)]:
    t = time.perf_counter()
    with Ex(max_workers=4) as e:
        list(e.map(cpu, [3_000_000] * 4))
    print(name, round(time.perf_counter() - t, 2))
# 本机实测: thread 1.49 秒, process 0.77 秒
```

进程池快了约一倍（没到 4 倍是因为机器核数和进程启动、数据序列化开销）。每个进程有自己的解释器和自己的 GIL，计算真正并行。

## 先分清任务类型

IO 密集任务（网络请求、文件读写、等数据库）用多线程完全没问题：线程等 IO 时会释放 GIL，其他线程照常跑。爬虫、批量调接口这类场景，线程池甚至 asyncio 都是对的选择，上多进程反而浪费。

计算密集任务（纯 Python 循环、数据处理、加解密的纯实现）才需要多进程。判断标准很简单：任务时间花在"等"上还是"算"上。

还有中间地带：numpy、pandas 这类库的底层是 C 实现，计算时会释放 GIL，多线程就能并行。用这些库做矩阵运算时别急着上多进程，先测。

## 多进程的代价

进程之间不共享内存，参数和返回值要序列化传递。传大对象（几百 MB 的列表）时序列化开销可能吃掉并行收益，这时要考虑共享内存或把数据分片到文件。进程池的 worker 函数必须能被 pickle，定义在模块顶层，闭包和 lambda 用不了。启动方式在不同平台也不同，Windows 和 macOS 默认 spawn，入口要放在 `if __name__ == "__main__"` 保护下。

## 小结

等 IO 用线程，纯计算用进程，C 扩展库先实测再决定。选型前花一分钟测线程池和进程池的实际耗时，比背 GIL 的定义有用。

延伸阅读：

- [Python asyncio 超时与取消](https://blogs.yzy15.dpdns.org/python-asyncio-timeout-cancellation-tutorial/)
