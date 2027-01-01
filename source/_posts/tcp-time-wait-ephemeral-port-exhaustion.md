---
title: 连接报 Cannot assign requested address：TIME_WAIT 把临时端口耗光了
date: 2027-01-01 20:45:00
categories: [服务器运维]
tags: [TCP, TIME_WAIT, 端口耗尽, 连接池, Linux]
description: 高频短连接场景下本机临时端口被 TIME_WAIT 占满，新连接直接失败。讲清四元组为什么限制并发、怎么数 TIME_WAIT、以及连接复用为什么是正解。
keywords: TIME_WAIT, 临时端口耗尽, Cannot assign requested address, ip_local_port_range, 连接复用
---

服务调下游接口，偶尔报 `Cannot assign requested address`，下游明明是好的，重启本服务就恢复，过阵子又犯。这是本机临时端口（ephemeral port）被耗光的典型症状，元凶通常是大量 TIME_WAIT。

## 为什么端口会不够

一条 TCP 连接由四元组唯一标识：源 IP、源端口、目的 IP、目的端口。客户端连同一个下游 IP:端口时，源端口只能从临时端口范围里取，Linux 默认 `net.ipv4.ip_local_port_range` 是 32768 到 60999，一共约 2.8 万个。主动关闭连接的一方要进入 TIME_WAIT，默认停留 60 秒（2MSL），期间这个四元组不能复用。

算笔账：每秒新建 500 条短连接、每条用完立刻关，60 秒窗口里就积压 3 万个 TIME_WAIT，超过端口总数，新连接无端口可用。不是下游扛不住，是本机先没号了。

## 先确认是不是这个问题

```bash
ss -tan state time-wait | wc -l
ss -tan dst <下游IP> state time-wait | wc -l
sysctl net.ipv4.ip_local_port_range
```

TIME_WAIT 数量逼近端口范围大小、且集中在同一个下游地址，基本就实锤了。注意服务端也会有 TIME_WAIT，但服务端监听端口固定、连接由不同客户端源端口区分，一般不构成瓶颈；出问题的基本是主动发起大量短连接的客户端。

## 正解是连接复用，不是调参数

第一优先是 HTTP keep-alive 加连接池：同一连接发多个请求，新建连接速率降一两个数量级，TIME_WAIT 自然消失。很多语言的默认 HTTP 客户端池子太小或干脆不复用，比如每次请求新建 client 对象，池子等于没建。检查连接池上限、空闲超时和是否复用了同一个 client 实例。

参数只能缓解，不能根治。扩大 `ip_local_port_range`（比如 1024 到 65535）把上限抬到约 6.4 万，治标。`tcp_tw_reuse=1` 允许把 TIME_WAIT 的端口复用给新的出站连接（需要时间戳支持，Linux 内核默认开启时间戳），对客户端场景是安全且有效的缓解，值得开。网上流传的 `tcp_tw_recycle` 早在内核 4.12 就移除了，看到还写这个参数的教程可以直接关掉。缩短 `tcp_fin_timeout` 只影响 FIN_WAIT_2，不影响 TIME_WAIT，别调错。

还有一种情况是连接泄漏：代码没关响应体、连接没回池子，池子被占满后新建连接顶上，TIME_WAIT 只是表象。连接池指标里活跃连接数只涨不跌，先查泄漏再谈参数。

## 小结

TIME_WAIT 本身是 TCP 保证可靠关闭的机制，不是故障。故障是"高频短连接加零复用"这个用法。先上连接池复用，再开 tw_reuse 兜底，最后才考虑扩端口范围，顺序别反。

延伸阅读：

- [Nginx 代理超时调优](https://blogs.yzy15.dpdns.org/nginx-proxy-timeout-tuning-guide/)
- [Linux OOM 与 cgroup 内存](https://blogs.yzy15.dpdns.org/linux-oom-cgroup-memory-guide/)
