---
title: 索引建了却不走：函数包裹列和前导通配符是两大杀手
date: 2027-01-16 09:15:00
categories: [服务器运维]
tags: [数据库, 索引, EXPLAIN, 查询优化, SQLite]
description: 字段上明明有索引，查询还是全表扫描。最常见的两个原因：对列用了函数、LIKE 带前导通配符。用 EXPLAIN 实测对比，并给出改写方法。
keywords: 索引失效, EXPLAIN, 函数包裹列, LIKE通配符, 全表扫描
---

慢查询排查时经常遇到这种困惑：字段上明明建了索引，EXPLAIN 一看还是全表扫描。索引不是建了就自动生效的，写法不对，优化器根本用不上。最常见的两个杀手：对列套函数、LIKE 前面带通配符。

## 实测对比

我用 SQLite 建了 2 万行表，phone 列有索引，逐条看执行计划：

```sql
CREATE INDEX idx_phone ON t(phone);
EXPLAIN QUERY PLAN SELECT * FROM t WHERE phone='13800000100';
-- SEARCH t USING INDEX idx_phone (phone=?)   走索引
EXPLAIN QUERY PLAN SELECT * FROM t WHERE substr(phone,1,11)='13800000100';
-- SCAN t                                      全表扫描
EXPLAIN QUERY PLAN SELECT * FROM t WHERE phone LIKE '%100';
-- SCAN t                                      全表扫描
```

原理不复杂：索引存的是列的原始值排好序，`substr(phone,...)` 算的是另一个值，索引里没有，优化器只能逐行算。LIKE '%100' 是后缀匹配，排序的索引帮不上忙；前缀匹配 '138%' 在大小写敏感的配置下可以转成范围查询走索引，我实测开启 case_sensitive_like 后计划变成了 SEARCH USING INDEX。

## 怎么改写

函数包裹列的典型场景是日期：`WHERE date(created_at)='2027-01-15'`。改成范围条件 `created_at>='2027-01-15' AND created_at<'2027-01-16'`，列保持裸奔，索引立刻生效。如果业务确实总按函数结果查，就建函数索引（表达式索引），把计算结果存进索引里，主流数据库都支持。

后缀匹配的场景比如按手机号尾号查，常规 B 树索引无能为力。常用解法是存一列反转字符串建索引，尾号查询变成反转列的前缀查询；或者上专门的搜索引擎。别指望调参数能救。

还有一类隐蔽失效：类型不一致导致的隐式转换。比如列是字符串、传参是数字，不同数据库行为不同，有的能走索引有的不能。上面实测里 SQLite 对数字传参仍走了索引，但换个数据库可能就全表扫了，传参类型和列类型对齐是最稳妥的习惯。

## 排查习惯

看到慢查询先 EXPLAIN，确认是 SEARCH 还是 SCAN，再回头看 WHERE 写法：列有没有被函数包住、通配符在不在开头、类型对不对齐。顺序别反，先怀疑写法，再怀疑索引本身。

## 小结

索引失效多数是写法问题：函数包裹列改范围条件或函数索引，前导通配符改反转列或搜索引擎，类型保持对齐。EXPLAIN 是唯一的裁判，别靠猜。

延伸阅读：

- [SQLite 报 database is locked：WAL 模式](https://blogs.yzy15.dpdns.org/sqlite-wal-concurrent-writes-guide/)
- [PostgreSQL shared_buffers 调优误区](https://blogs.yzy15.dpdns.org/postgresql-shared-buffers-tuning-myths/)
