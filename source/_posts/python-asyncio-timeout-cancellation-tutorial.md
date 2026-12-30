---
title: Python asyncio 超时与取消：timeout 上下文和 CancelledError 的正确姿势
date: 2026-12-30 20:15:00
categories: [编程教程]
tags: [Python, asyncio, 异步编程, 超时]
description: asyncio.timeout 怎么用、CancelledError 为什么必须往外抛、gather 取消时子任务去哪了。用可运行代码讲清异步取消的三个常见坑。
keywords: asyncio timeout, CancelledError, Python异步取消, asyncio教程
---

异步代码里最容易写错的不是并发本身，而是取消：请求超时了，任务真的停了吗？资源释放了吗？异常被谁吞了？这篇用 Python 3.11 引入的 `asyncio.timeout` 把这件事讲清楚，代码在 Python 3.12 上实测通过。

## timeout 上下文：超时即取消

```python
import asyncio

async def slow(name, delay):
    try:
        await asyncio.sleep(delay)
        return name
    except asyncio.CancelledError:
        print(f"{name} cancelled, cleaning up")
        raise

async def main():
    try:
        async with asyncio.timeout(0.2):
            print(await slow("job", 1))
    except TimeoutError:
        print("timed out")
    results = await asyncio.gather(slow("a", 0.05), slow("b", 0.1))
    print(results)

asyncio.run(main())
```

输出是：

```
job cancelled, cleaning up
timed out
['a', 'b']
```

机制上，`asyncio.timeout` 到期时取消当前任务，`slow` 里的 `await` 抛出 `CancelledError`，清理逻辑执行后重新抛出，timeout 上下文把这个取消转换成 `TimeoutError` 给外层。相比老式的 `asyncio.wait_for`，上下文写法能包住一整段逻辑而不是单个协程，超时范围更明确。

## 坑一：吞掉 CancelledError

在 `except CancelledError` 里做清理是对的，但清理完必须 `raise`。如果把异常吞掉、正常返回，取消机制就被破坏了：timeout 以为任务还在跑，外层迟迟收不到 `TimeoutError`，甚至整个事件循环的关闭流程都会被拖住。记住一条规则：捕获 `CancelledError` 只为了清理，清理完永远往外抛。

还有一个隐蔽版本：用裸 `except Exception` 包住 await。Python 3.8 起 `CancelledError` 继承自 `Exception`，所以宽泛的异常捕获会顺手把取消也吞了。写重试逻辑时要么排除 `CancelledError`，要么先单独捕获再抛出。

## 坑二：取消是协作式的

取消不是强杀。任务只在下一个 `await` 点收到 `CancelledError`；如果协程里有一段长时间的同步计算，或者调用了阻塞的同步 IO，取消信号就一直挂着，超时形同虚设。CPU 密集活儿应该丢到 `asyncio.to_thread` 或进程池，阻塞调用同理。判断标准很简单：一段代码如果几百毫秒内没有 await，它就不该直接写在协程里。

## 坑三：gather 的取消传播

`asyncio.gather` 默认 `return_exceptions=False`：任何一个子任务抛异常，gather 立刻把异常抛给调用方，但其他子任务并不会被自动取消，它们还在后台继续跑，可能继续写数据库、发请求，而调用方以为已经失败结束了。需要“一个失败全部停”的语义时，Python 3.11 的 `asyncio.TaskGroup` 是更好的选择：任一任务失败，其余任务会被取消并等待收尾，异常以 ExceptionGroup 形式汇总。反过来，如果每个子任务的结果都要、失败也要单独记录，就给 gather 传 `return_exceptions=True`，然后逐个检查结果里是不是异常实例。

## 超时数值怎么定

给每一次外部调用设超时，而不是给整段业务设一个大超时。单次 HTTP 请求、单次数据库查询各自有上限，故障定位才精确；整段业务的 deadline 再在外层包一层 `asyncio.timeout` 兜底。没有超时的 await 是异步系统里最常见的假死来源：连接半开、上游不回包，任务就永远挂在那里，连接池被一点点耗尽。

取消语义搞对了，异步代码的故障模式就从“莫名卡死”变成“明确超时、干净退出”，这是两种完全不同的运维体验。

## 相关阅读

- [C 语言实现环形缓冲区](https://blogs.yzy15.dpdns.org/c-ring-buffer-implementation-tutorial/)
- [LLM 前缀缓存实战](https://blogs.yzy15.dpdns.org/llm-prompt-cache-prefix-design/)
