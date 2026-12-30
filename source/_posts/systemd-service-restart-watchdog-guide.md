---
title: systemd 服务老是假死：Restart 策略和 Watchdog 才是正解
date: 2026-12-30 14:40:00
categories: [服务器运维]
tags: [systemd, Linux, 服务管理, Watchdog]
description: 进程还在但不干活，Restart=always 救不了。讲清 Restart 策略的适用边界，以及 WatchdogSec 如何检测假死并自动拉起。
keywords: systemd Restart, WatchdogSec, 服务假死, Linux运维
---

自建服务最难受的故障不是崩溃，而是假死：进程还在，端口还监听着，就是不处理请求。`systemctl status` 显示 active (running)，监控探活如果只看进程存在，也是一片绿。等用户投诉了才发现，已经挂了几个小时。

## Restart 只管进程退出

systemd 的 `Restart=` 策略处理的是进程退出后要不要拉起：`on-failure` 在非零退出、被信号杀死、超时时重启；`always` 连正常退出也重启；`on-abnormal` 只管信号和看门狗超时。配合 `RestartSec=` 控制间隔，避免崩溃循环把 CPU 打满；再配 `StartLimitBurst` 和 `StartLimitIntervalSec`，短时间内反复失败就停止重试并进入 failed 状态，让告警能真正触发，而不是无限重启掩盖问题。

但假死时进程根本没退出，Restart 再怎么配都不会触发。这就是 Watchdog 要解决的问题。

## Watchdog：让服务自己报平安

在 unit 里设置 `WatchdogSec=30s` 后，systemd 会要求服务定期通过 sd_notify 发送 `WATCHDOG=1` 心跳；超过时限没收到，就判定服务假死，按 `Restart=` 策略处理（发送 SIGABRT 后重启）。

服务侧的改造并不复杂。以 Python 为例，不引入第三方库也能直接往 `NOTIFY_SOCKET` 发数据报：

```python
import os, socket

def notify(msg: str) -> None:
    path = os.environ.get("NOTIFY_SOCKET")
    if not path:
        return
    if path.startswith("@"):
        path = "\0" + path[1:]
    with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as s:
        s.connect(path)
        s.sendall(msg.encode())
```

启动完成后发 `READY=1`（unit 需 `Type=notify`），主循环每轮发 `WATCHDOG=1`。关键是心跳必须发在真正干活的逻辑里：如果用一个独立线程无脑定时发心跳，主线程死锁了心跳照样正常，Watchdog 就形同虚设。正确做法是主循环处理完一轮任务才发，或者心跳线程检查主循环的进度计数器有没有推进。

## 几个容易踩的坑

第一，`WatchdogSec` 设太短，服务做一次耗时操作（比如全量同步、GC 长停顿）就会被误杀。按最慢一轮任务的耗时留足余量，宁可 60 秒也别 5 秒。

第二，重启前要留证据。被 Watchdog 杀掉时，`journalctl -u 服务名` 里能看到 watchdog timeout 记录；应用自己也应该在关键路径打日志，否则只知道“被重启了”，不知道为什么假死，下次还会犯。

第三，依赖顺序。服务依赖数据库时，用 `After=` 和 `Wants=` 表达顺序，但不要指望 systemd 保证数据库“可用”——它只保证进程启动了。应用启动时自己做带重试的连接检查，比在 unit 里写一堆 ExecStartPre 睡眠可靠。

第四，资源限制顺手加上。`MemoryMax=` 能防止单个服务吃光内存拖死整机，`CPUQuota=` 限制 CPU 占比。这些和 Watchdog 配合，故障半径就被关在服务自己里面。

## 一个可用的 unit 骨架

```ini
[Unit]
Description=My Worker
After=network.target

[Service]
Type=notify
ExecStart=/usr/local/bin/my-worker
Restart=on-failure
RestartSec=5s
WatchdogSec=60s
MemoryMax=512M
StartLimitBurst=5
StartLimitIntervalSec=300s

[Install]
WantedBy=multi-user.target
```

崩溃能自愈，假死能被发现，反复失败能停下来告警。这三件事配齐，半夜被叫醒的概率就小很多。

## 相关阅读

- [Redis maxmemory 与淘汰策略怎么选](https://blogs.yzy15.dpdns.org/redis-maxmemory-eviction-policy-guide/)
- [Windows 服务账户的最小权限](https://blogs.yzy15.dpdns.org/windows-service-account-least-privilege/)
