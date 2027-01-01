---
title: 跨年日志与时间处理：年份边界、ISO 周和时区，三个坑一次说清
date: 2027-01-03 14:30:00
categories: [服务器运维]
tags: [时间处理, 时区, 日志, ISO周, Python]
description: 跨年夜最容易暴露时间代码的毛病：日志按年切分错位、ISO 周年和日历年混用、本地时间当 UTC 存。逐个拆开讲，附本地实测的 Python 代码。
keywords: 跨年日志, 时间戳时区, ISO周, zoneinfo, 日志切分
---

每年跨年夜，总有系统的日志、报表或定时任务出点小状况，原因不在流量，而在时间代码里埋了一年的边界问题。三个最常见的坑，趁新年一次说清。

## 坑一：ISO 周年不是日历年

用「年第几周」做报表分区时，`%Y` 是日历年，`%V` 是 ISO 周数，两者拼在一起会在跨年周出错：某天明明属于上一年的第 53 周，却被标成新年的第 53 周，或者周数倒退。我本地实测：

```python
import datetime
d = datetime.date(2026, 12, 28)
print(d.isocalendar())            # IsoCalendarDate(year=2026, week=53, weekday=1)
print(d.strftime("%Y-%W"))        # 2026-52，不同口径
print(datetime.date(2027, 1, 1).strftime("%G-W%V"))  # 2026-W53
```

注意最后一行：2027 年 1 月 1 日的 ISO 周年是 2026。规则很简单：要 ISO 周，就用 `%G-W%V` 成套使用；要日历年月，就用 `%Y-%m`。混搭是 bug 的源头。

## 坑二：本地时间当 UTC 存

日志和数据库里存时间，统一存 UTC、展示时转本地，是老生常谈，但跨年时问题最显眼：北京时间 1 月 1 日凌晨的记录，在 UTC 里还是上一年 12 月 31 日，按年统计时两边对不上账。实测转换：

```python
import datetime
from zoneinfo import ZoneInfo
dt = datetime.datetime(2027, 1, 1, 0, 30, tzinfo=ZoneInfo("Asia/Shanghai"))
print(dt.astimezone(datetime.timezone.utc).isoformat())
# 2026-12-31T16:30:00+00:00
```

关键是给时间对象带上时区（aware datetime），没有时区的 naive 时间一旦跨系统传递，谁都不知道它到底是哪个时区的，跨年对账时最难查。

## 坑三：日志按年切分，切在错误的一刀上

按日期滚动的日志文件，跨年夜会出现「新年第一天日志写进旧文件」或反过来的情况，多半是切分逻辑用了进程启动时缓存的日期，或者时区和业务口径不一致。检查两件事：切分判断是不是每次写入时取当前时间，而不是启动时算一次；切分用的时区是不是和报表口径一致。跨年夜人不在，这类问题会安静地错一整天，事后补数据比提前改代码贵得多。

时间代码平时不显眼，边界一到全是事。新年第一周把这三处 grep 一遍：`%Y` 和 `%V` 有没有混搭、存库时间带不带时区、日志切分取的是不是实时时间。半小时的事，能省掉明年跨年夜的电话。

延伸阅读：

- [Python asyncio 超时与取消](https://blogs.yzy15.dpdns.org/python-asyncio-timeout-cancellation-tutorial/)
- [TLS 证书到期监控](https://blogs.yzy15.dpdns.org/tls-certificate-expiry-monitoring-guide/)
