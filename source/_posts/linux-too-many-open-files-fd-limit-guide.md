---
title: Too many open files 排查：文件描述符上限、泄漏定位与调参顺序
date: 2027-01-06 20:45:00
categories: [服务器运维]
tags: [Linux, 文件描述符, ulimit, 故障排查]
description: 报 Too many open files 时，先分清是上限太低还是描述符泄漏。本文给出查当前占用、看进程上限、定位泄漏来源的命令顺序，以及调参时别踩的坑。
keywords: Too many open files, 文件描述符, ulimit, EMFILE, 泄漏排查
---

服务跑几天后开始报 `Too many open files`，重启就好、过几天又犯——这是文件描述符（fd）问题的典型症状。处理顺序很重要：一上来就调大上限，泄漏的话只是把发病时间往后推。

## 先看占用和上限

```bash
ls /proc/<PID>/fd | wc -l        # 当前打开的描述符数
cat /proc/<PID>/limits | grep -i "open files"
```

两个数一对比就知道离上限多远。再看占用构成：`ls -l /proc/<PID>/fd` 里 socket、普通文件、管道各占多少。socket 占大头多半是连接没关，普通文件占大头多半是打开文件没释放，方向完全不同。Python 里查自身上限我本地实测过：

```python
import resource, os
soft, hard = resource.getrlimit(resource.RLIMIT_NOFILE)
print(soft, hard, len(os.listdir("/proc/self/fd")))
```

soft 是当前生效上限，hard 是能调到的天花板。

## 分清泄漏还是上限低

隔几分钟采样一次占用数：持续单调上涨、不回落，是泄漏；随流量涨落、峰值顶到上限，是上限太低或连接池没控住。泄漏常见来源：异常分支里忘了关文件或连接、用了连接池却每次新建、日志或临时文件句柄没释放。修泄漏靠代码里用上下文管理器（`with`）保证关闭，而不是靠调参。

## 调参的正确顺序

确认不是泄漏后才调上限。注意三层：系统级 `fs.file-max`、用户级 limits、服务管理器给进程的上限，实际生效的是最小的那个。改完必须重启进程并重新看 `/proc/<PID>/limits` 验证，只改配置文件不验证等于没改。还要留余量：上限调到 65535 的同时，连接池、线程数这些会放大 fd 占用的参数也要一起算，不然下次顶到的就是内存。

最后把 fd 占用率纳入监控，80% 告警。等报错了再查，用户已经先遇到了。

延伸阅读：

- [TCP TIME_WAIT 与临时端口耗尽](https://blogs.yzy15.dpdns.org/tcp-time-wait-ephemeral-port-exhaustion/)
- [Linux OOM 与 cgroup 内存](https://blogs.yzy15.dpdns.org/linux-oom-cgroup-memory-guide/)
