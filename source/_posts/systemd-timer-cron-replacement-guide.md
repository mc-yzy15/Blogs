---
title: systemd timer 替代 cron：可查日志、可补跑的定时任务
date: 2027-01-07 09:15:00
categories: [运维]
tags: [systemd, timer, cron, 定时任务]
description: cron 任务失败了没人知道、关机错过不补跑。systemd timer 自带日志、状态查询和 Persistent 补跑，值得迁移。
keywords: systemd timer, 替代 cron, OnCalendar, Persistent
---

cron 用了几十年，但它有三个老毛病：任务失败只发一封没人看的本地邮件、机器关机错过的任务不会补跑、想查上次运行结果得翻日志文件。`systemd timer` 把定时任务纳入服务管理，这三个问题都有现成答案。

## 写法：一对 service + timer

定时任务拆成两个单元：service 定义「做什么」，timer 定义「什么时候做」。

```ini
# /etc/systemd/system/backup.service
[Unit]
Description=Nightly backup
[Service]
Type=oneshot
ExecStart=/usr/local/bin/backup.sh
```

```ini
# /etc/systemd/system/backup.timer
[Unit]
Description=Run backup nightly
[Timer]
OnCalendar=*-*-* 03:30:00
Persistent=true
RandomizedDelaySec=10min
[Install]
WantedBy=timers.target
```

`systemctl enable --now backup.timer` 后生效。`Persistent=true` 是关键：机器在 03:30 关机，开机后会立刻补跑一次，cron 做不到。`RandomizedDelaySec` 给触发时间加随机抖动，避免多台机器同一秒挤爆下游。

## 先验证日历表达式

OnCalendar 语法比 cron 表达式直观，但写错了任务就不跑。启用前用 `systemd-analyze calendar` 验证下一次触发时间，本地已实测（systemd 255）：

```bash
systemd-analyze calendar 'Mon..Fri 09:30' --iterations=3
# Normalized form: Mon..Fri *-*-* 09:30:00
# Next elapse: Fri 2027-01-01 09:30:00 UTC
# Iteration #2: Mon 2027-01-04 09:30:00 UTC
```

注意输出时区，服务器时区和业务预期不一致是定时任务最常见的事故来源。

## 运维体验的差距

`systemctl list-timers` 一眼看到所有定时任务的上次和下次运行；`systemctl status backup.service` 看最近一次执行结果和退出码；`journalctl -u backup.service` 查完整日志，和其他服务统一管理。任务还能声明依赖（等网络就绪再跑）、设资源限制、失败时触发告警单元。

迁移建议：新任务直接用 timer，老 cron 任务在下次改动时顺手迁。唯一保留 cron 的理由是脚本要跑在没有 systemd 的环境里。除此之外，timer 是全面更优的默认选择。

## 失败告警与迁移清单

定时任务迁到 timer 后，把失败告警也一并补上：在 service 里加 `OnFailure=alert@%n.service`，再写一个通用的告警单元，任务失败时自动发消息或邮件，内容带上单元名和最近日志。比 cron 的本地邮件可靠得多，也不用每个脚本自己写告警逻辑。迁移老 cron 任务时按清单逐项过：先把 crontab 全部导出存档，逐条确认任务内容、执行用户、环境变量和工作目录——cron 环境极简，很多脚本依赖默认 PATH，迁到 service 后要在单元里显式写 `Environment=` 和 `WorkingDirectory=`，这是迁移翻车的第一名。时间表达式转换后用 `systemd-analyze calendar` 验证下一次触发，并和原 cron 语义对照，尤其注意 cron 的「日和星期同时限定是或关系」这种反直觉规则，timer 里没有这个坑，但转换时要按原意改写。每个任务迁移后手动触发一次 `systemctl start xxx.service` 验证能跑通，再启用 timer 并从 crontab 删除原条目，避免双跑。全部迁完后 `systemctl list-timers` 就是一张总览表，哪个任务上次失败、下次什么时候跑，一眼看清，这正是 cron 时代最缺的东西。

还有一个细节值得单独强调：timer 的触发时间默认按系统时区解释，服务器时区如果和业务预期不一致，任务会在错误的时间跑，而且表面上一切正常。启用每个 timer 前，用 `systemd-analyze calendar` 把下一次触发的绝对时间打印出来核对，并确认机器时区设置符合预期。跨时区团队最好在单元里用 UTC 时间表达触发时刻，文档里注明换算关系，避免夏令时切换时任务漂移一小时。这类问题不报错、只悄悄跑错时间，是定时任务里最难发现的一类，靠启用前的核对习惯来防。

延伸阅读：

- [定时任务时区与夏令时坑](https://blogs.yzy15.dpdns.org/cron-timezone-dst-pitfalls/)
