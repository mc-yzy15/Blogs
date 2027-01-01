---
title: 分页越翻越慢还重复：游标分页为什么比 OFFSET 稳
date: 2027-01-11 09:15:00
categories: [开发实践]
tags: [分页, 数据库, API 设计, 游标分页]
description: OFFSET 分页翻到深处要扫描并丢弃大量行，数据有插入时还会重复和漏读。游标分页用上一页的排序键定位，讲清实现和它不适合的场景。
keywords: 游标分页, OFFSET 分页, keyset pagination, 深分页, API 分页设计
---

列表接口用 `LIMIT 20 OFFSET 10000` 翻到第 500 页时变慢，很多人第一反应是加索引。索引确实要加，但 OFFSET 本身有个结构问题：数据库必须先数出前面 10000 行再丢掉，翻得越深，丢得越多。另一个更隐蔽的问题是数据在翻页期间有插入时，同一条记录会在两页里重复出现，或者被直接跳过。

## 重复是怎么发生的

用一列数字模拟：第一页取 1 到 5，期间有人插入了 0，第二页用 OFFSET 取到的就是 5 到 9，5 重复了。游标分页记住第一页最后一条的排序键，下一页从「大于 5」开始取，插入的数据在游标之前，不影响后面的页。

```python
rows = list(range(1, 21))
page1 = rows[:5]              # [1, 2, 3, 4, 5]
rows.insert(0, 0)             # 翻页期间插入新数据
page2_offset = rows[5:10]     # [5, 6, 7, 8, 9]，5 重复
page2_cursor = [r for r in rows if r > page1[-1]][:5]
print(page2_offset, page2_cursor)  # [5..9] 与 [6..10]
```

这段实测输出正是 `[5, 6, 7, 8, 9]` 和 `[6, 7, 8, 9, 10]`。落到 SQL 上，游标分页长这样：

```sql
SELECT * FROM posts
WHERE (created_at, id) < (:last_created_at, :last_id)
ORDER BY created_at DESC, id DESC
LIMIT 20;
```

## 三个实现要点

第一，排序键必须唯一且稳定。只用 `created_at` 排序，同一秒的多条记录顺序不确定，翻页就会漏；加上主键做第二排序键，用复合游标定位。第二，游标对客户端不透明：把排序键编码成一段字符串（比如 base64 的 JSON）返回，客户端原样传回，不要让客户端自己拼字段，否则以后改排序规则就成了破坏性变更。第三，判断有没有下一页时多取一条，`LIMIT 21` 取回 21 条说明还有下一页，返回前把多的一条截掉，省掉一次 `COUNT(*)`。

## 它不适合的场景

游标分页不能跳页，也算不出总页数。后台管理界面要「跳到第 37 页」「共 120 页」，那是 OFFSET 的主场，而且后台数据量和访问频率通常撑得起。信息流、消息列表、移动端无限滚动这类只能顺序往下翻的场景，游标分页既快又稳。选型标准就一条：用户需不需要跳页和总页数，不需要就用游标。

还有个折中做法：前几页用 OFFSET（浅翻页丢弃量小），深翻页切游标。但两套逻辑并存的维护成本往往不值得，除非接口同时服务后台和信息流两种形态。

延伸阅读：

- [PostgreSQL shared_buffers 调优误区](https://blogs.yzy15.dpdns.org/postgresql-shared-buffers-tuning-myths/)
- [SQLite 报 database is locked：WAL 模式和 busy_timeout](https://blogs.yzy15.dpdns.org/sqlite-wal-concurrent-writes-guide/)
