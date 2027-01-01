---
title: 连接假死查不出来：TCP Keepalive 参数到底该怎么调
date: 2027-01-14 20:45:00
categories: [服务器运维]
tags: [TCP, Keepalive, 长连接, 网络]
description: 对端机器断电后连接还显示 ESTABLISHED，请求发出去石沉大海。讲清 TCP Keepalive 三个参数的含义、默认值为何太慢，以及应用层心跳和它的分工。
keywords: TCP Keepalive, 长连接假死, tcp_keepalive_time, 心跳检测
---

长连接服务有个经典故障：对端机器断电或网络被拔，本地连接状态还显示 ESTABLISHED，请求写进 socket 没报错，响应却永远不来，线程就这么挂着。TCP 本身没有"对方还活着吗"的周期性检查——除非你打开 Keepalive。问题是它的默认参数慢得离谱，打开了也基本等于没打开。

## 三个参数各管什么

Keepalive 的行为由三个参数决定：`tcp_keepalive_time` 是连接空闲多久后开始探测，`tcp_keepalive_intvl` 是探测包间隔，`tcp_keepalive_probes` 是连续多少次没回应判定连接死亡。Linux 默认值分别是 7200 秒、75 秒、9 次。也就是说对端消失后，最坏要等两小时才开始探测，再花十多分钟确认死亡——对业务来说这和永远发现不了没区别。

我实测了 Python 里打开 Keepalive 并读回参数：

```python
import socket
s = socket.socket()
s.setsockopt(socket.SOL_SOCKET, socket.SO_KEEPALIVE, 1)
print(s.getsockopt(socket.SOL_SOCKET, socket.SO_KEEPALIVE))        # 1
print(s.getsockopt(socket.IPPROTO_TCP, socket.TCP_KEEPIDLE))      # 7200
```

`TCP_KEEPIDLE` 读回来正是默认的 7200 秒，印证了上面的说法。注意 Keepalive 是连接级开关，要对每个 socket 单独打开；改系统级参数（`/proc/sys/net/ipv4/tcp_keepalive_*`）影响的是所有连接的默认值，但应用没开 `SO_KEEPALIVE` 的连接仍然不探测。

## 合理取值和分工

生产环境常见配置是空闲 60 秒开始探测、间隔 10 秒、3 次失败判定死亡，最坏约 90 秒发现假死。设置方法是在代码里对每个连接设 `TCP_KEEPIDLE`、`TCP_KEEPINTVL`、`TCP_KEEPCNT`，而不是改全局——不同业务对探测频率的容忍度不同，全局一刀切容易误伤。

但要清楚 Keepalive 的边界：它只能发现"对端机器或网络没了"，发现不了"对端进程卡死但内核还在"。进程假死时，内核照样回探测包的 ACK，连接看起来一切正常。所以严肃的长连接系统都做应用层心跳：定时发业务层 ping，超时没回 pong 就断开重连。两者的分工是，Keepalive 做兜底清理僵尸连接，应用心跳负责业务可用的判定。数据库连接池、消息队列客户端大多内置了心跳和探活配置，优先用它们自带的，裸 socket 才需要自己补。

还有一个相关坑：中间有 NAT 或防火墙时，空闲连接会被中间设备悄悄回收，之后发数据直接失败或挂起。Keepalive 探测包能顺带保活 NAT 映射，这也是长连接要开它的另一个理由，探测间隔要小于中间设备的空闲超时，常见取 30 到 60 秒。

总结一句：Keepalive 不是开或不开的问题，是参数按业务调没调的问题。默认值是为"别打扰网络"设计的，不是为你的故障恢复设计的。

调参数时还要考虑探测带来的额外流量。连接数上万的服务，如果每个连接每分钟发一个探测包，流量本身不大，但会让所有连接都保持活跃状态，影响中间设备的空闲回收和移动端的省电策略。客户端在移动网络下还要考虑运营商 NAT 的超时通常更短，心跳间隔要相应缩短，同时给重连加退避，避免网络恢复瞬间所有客户端同时涌回来把服务端打垮。这些细节决定了长连接系统在真实网络里的表现，参数表只是起点，上线后要靠监控数据再微调。

延伸阅读：

- [连接报 Cannot assign requested address：TIME_WAIT 把临时端口耗光了](https://blogs.yzy15.dpdns.org/tcp-time-wait-ephemeral-port-exhaustion/)
- [Nginx 反向代理超时别乱改：connect、send、read 三个超时各管一段](https://blogs.yzy15.dpdns.org/nginx-proxy-timeout-tuning-guide/)
