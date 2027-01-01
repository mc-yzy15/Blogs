---
title: 改到一半要修线上 bug：git worktree 多目录并行开发
date: 2027-01-14 14:30:00
categories: [开发工具]
tags: [Git, worktree, 分支, 开发效率]
description: 功能开发到一半要切分支修紧急 bug，stash 来回倒腾又怕丢。git worktree 让一个仓库同时检出多个分支到不同目录，讲清用法、限制和清理方法。
keywords: git worktree, 多分支并行, 切换分支, git 技巧
---

这个场景每个开发者都遇到过：功能分支改到一半，文件改了七八个还没提交，线上突然报 bug 要立刻修。常规操作是 `git stash` 把改动藏起来、切到主分支修 bug、再切回来 `stash pop`，祈祷别冲突。stash 堆多了还会忘记哪个是哪个。其实 Git 早就准备了更干净的办法：worktree，一个仓库同时检出多个工作目录，每个目录一个分支，互不干扰。

## 基本用法

在仓库里执行一条命令，就能在旁边的目录里检出另一个分支：

```bash
git worktree add ../repo-hotfix -b hotfix main
cd ../repo-hotfix   # 在这里修 bug，提交，推送
```

`-b hotfix` 表示新建 hotfix 分支并检出到 `../repo-hotfix` 目录；如果分支已存在，去掉 `-b` 直接写分支名。两个目录共享同一个 `.git` 对象库，提交、分支、远程都是同一套，在 hotfix 目录里提交的改动，主目录立刻能看到这个分支的更新，不用 fetch 同步。我实测了完整流程：添加 worktree 后 `git worktree list` 显示两个目录各挂一个分支，修完用 `git worktree remove ../repo-hotfix` 移除，干净利落，原目录里未提交的改动全程没被碰过。

## 适合什么场景

除了紧急修 bug，worktree 还有几个好用场合：同时跑两个分支的服务做对比测试（记得改端口）；代码评审时检出同事的分支实际运行，又不打断自己的开发；长期维护多个版本分支，每个版本一个目录，改哪个进哪个。配合编辑器多窗口，每个 worktree 开一个窗口，上下文完全隔离，比在一个目录里来回切分支清爽得多。

## 限制和注意事项

第一，同一个分支不能同时被两个 worktree 检出，Git 会直接报错——这是保护机制，防止两个目录同时改同一分支把索引弄乱。第二，每个 worktree 有独立的暂存区和未跟踪文件，`node_modules` 这类依赖目录每个 worktree 要单独装一份，磁盘占用会翻倍，大项目要心里有数；可以把依赖目录做符号链接共享，但要确认工具链不介意。第三，手动删掉 worktree 目录后，Git 里还留着登记，要用 `git worktree prune` 清理失效记录，否则同名分支再检出会被拒绝。第四，worktree 目录里有个 `.git` 文件（不是目录）指向主仓库，别把它当普通文件提交或删除。

养成习惯后，stash 的使用频率会大幅下降。stash 适合"改动先放几分钟"，worktree 适合"两条线要并行一段时间"。分清这两个工具，分支切换就不再是打断思路的事。

实际使用中还有两个小技巧。一是把 worktree 目录统一放在仓库旁边的固定位置并起好名字，比如主仓库叫 app，旁边的就叫 app-hotfix、app-review，一眼能看出用途，清理时也不容易误删。二是如果项目有本地配置文件（环境变量、本地设置）不进版本库，新 worktree 里要手动复制一份过去，否则服务起不来还要排查半天；可以把这一步写进项目文档或做一个小脚本，创建 worktree 时自动同步这些文件，省得每次靠记忆。

延伸阅读：

- [git reset --hard 之后代码没了？reflog 能把提交找回来](https://blogs.yzy15.dpdns.org/git-reflog-recover-deleted-branch/)
- [C 语言实现环形缓冲区：绕回拷贝、满空判定与所有权](https://blogs.yzy15.dpdns.org/c-ring-buffer-implementation-tutorial/)
