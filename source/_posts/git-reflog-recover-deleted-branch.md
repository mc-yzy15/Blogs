---
title: git reset --hard 之后代码没了？reflog 能把提交找回来
date: 2027-01-12 20:45:00
categories: [开发工具]
tags: [Git, reflog, 版本控制, 数据恢复]
description: 误删分支、reset --hard 回退过头、rebase 改乱历史，提交其实还在本地。用 reflog 定位丢失的提交并恢复，讲清它的保存期限和救不回来的情况。
keywords: git reflog, 恢复提交, reset --hard, 误删分支, git 找回代码
---

手一抖 `git reset --hard HEAD~1`，或者把没合并的分支删了，第一反应通常是"完了"。先别急着重写：只要那次提交曾经存在于你的本地仓库，它大概率还躺在对象库里，只是没有分支指向它了。reflog 记录了 HEAD 和各分支引用的每一次移动，相当于本地的"操作流水账"，顺着它就能把丢失的提交找回来。

## 实测：reset 之后再恢复

我在临时仓库里完整走了一遍：提交 v1、v2，然后 `reset --hard HEAD~1` 回退到 v1，此时文件内容变回 v1，看起来 v2 没了。查 reflog：

```bash
git reflog -2 --format='%h %gs'
# 1a0135b reset: moving to HEAD~1
# 2e34db2 commit: v2
```

第二行就是丢失的 v2 提交。恢复只需要把 HEAD 指回去：

```bash
git reset --hard HEAD@{1}
cat f   # 内容恢复为 v2
```

`HEAD@{1}` 表示"HEAD 上一次所在的位置"。也可以用 reflog 里显示的提交哈希直接操作，或者先建一个分支把提交钉住再慢慢处理：`git branch recover 2e34db2`。后一种更稳妥，尤其当你不确定那是不是你要找的提交时，先钉住再检查，不会把现状越弄越乱。

## 常见场景怎么找

误删分支：`git reflog` 里找那条分支最后一次提交的哈希，用 `git branch 分支名 哈希` 重建。rebase 改乱了：reflog 里有 rebase 开始前的位置，`git reset --hard HEAD@{n}` 回到 rebase 之前重来。`git commit --amend` 改坏了提交：amend 前的版本同样在 reflog 里。查看某个分支自己的流水用 `git reflog show 分支名`；想看所有引用的记录加 `--all`。

一个实用习惯：动手恢复前先 `git status` 确认工作区干净，`reset --hard` 会丢弃未提交的修改，别为了救旧提交又丢了新改动。有未提交内容时先 `git stash` 或提交到临时分支。

## reflog 救不回来的情况

reflog 是本地记录，不随 push 同步，换台机器就没有了。它的条目有保存期限：默认可达提交的 reflog 保留 90 天，不可达的保留 30 天（`gc.reflogExpire` 和 `gc.reflogExpireUnreachable`），过期后对象会被垃圾回收真正删除。所以发现丢了要尽快找，拖一个月可能就真没了。

还有三类东西 reflog 从来救不了：从未提交过的文件（没进过对象库）、`git clean -fd` 删掉的未跟踪文件、以及已经 `git gc` 清理过的悬空对象。想验证对象还在不在，可以用 `git fsck --lost-found` 扫描悬空提交，作为 reflog 找不到时的最后一招。

说到底，reflog 是安全网不是保险箱。重要工作及时提交、及时推送到远程，才是真正的防丢。安全网的价值在于，出事时你知道先查哪里，而不是慌着重写。

还有一个容易被忽略的细节：reflog 记录的是引用移动，不是文件内容本身。如果丢的是某次提交里的某个文件，而那次提交还在，先用 `git show 提交哈希:路径` 把单个文件捞出来，比整体 reset 更安全，不会动到其他文件。恢复前也可以先 `git diff HEAD 目标哈希` 看清楚两个版本差多少，确认无误再动手。把恢复操作本身也当成一次变更对待：先看差异、再执行、执行后验证，这三步能避免二次事故。

延伸阅读：

- [C 语言进阶：从零实现一个哈希表，理解冲突、扩容与内存所有权](https://blogs.yzy15.dpdns.org/c-hash-table-implementation-tutorial/)
- [新年数据备份演练：备份显示成功不算数，能恢复出来才算](https://blogs.yzy15.dpdns.org/new-year-backup-restore-drill-checklist/)
