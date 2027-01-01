---
title: 共享目录总有人改不了文件：umask 和 setgid 一次讲清
date: 2027-01-17 14:30:00
categories: [服务器运维]
tags: [Linux, umask, 权限, setgid]
description: 团队共享目录里 A 建的文件 B 改不了，chmod 777 又不敢用。讲清 umask 如何决定新文件权限、setgid 如何让目录自动继承组，配出不用反复修权限的共享目录。
keywords: umask, setgid, Linux 共享目录权限, 文件权限继承
---

多人共用一台服务器时有个反复出现的摩擦：张三在共享目录建的文件，李四打开只能看不能改；管理员 chmod 一把，过两天新文件又出同样的问题；最后有人提议 777，被安全规范挡回去。其实这事有标准解法，关键在两个概念：umask 决定新文件默认权限，setgid 决定新文件归哪个组。两个配齐，共享目录就能自理。

## umask 在做什么

程序创建文件时申请的权限通常是 666（文件）或 777（目录），系统会用 umask 把其中某些位"扣掉"。umask 022 的意思是扣掉组和其他人的写权限，于是新文件是 644、新目录 755——这就是大多数系统默认只读共享的原因。umask 002 只扣其他人的写权限，新文件 664、目录 775，同组可写。

我实测了两种 umask 下建文件的权限，结果和预期一致：

```bash
(umask 002; touch f1; stat -c '%a' f1)   # 664
(umask 022; touch f2; stat -c '%a' f2)   # 644
```

查看当前 umask 直接敲 `umask`；它由 shell 启动脚本或 PAM 配置决定，服务进程则看 systemd unit 里的 `UMask=` 设置。注意 umask 是进程属性，改了当前 shell 的不影响已运行的服务，排查"为什么这个服务建的文件权限不对"时要看服务自己的配置。

## setgid 解决归组问题

光把 umask 改成 002 还不够：文件默认归创建者的主组，如果团队成员主组各不相同，664 的"组可写"写的是各自的组，别人还是改不了。解法是给共享目录加 setgid 位：目录设置 setgid 后，在里面新建的文件和子目录自动继承目录的所属组，而不是创建者的主组。

```bash
sudo groupadd team
sudo usermod -aG team zhangsan
sudo usermod -aG team lisi
sudo mkdir -p /srv/shared
sudo chgrp team /srv/shared
sudo chmod 2770 /srv/shared
```

权限 2770 里开头的 2 就是 setgid 位，`stat` 显示为 `drwxrws---`，组权限位上的 s 就是标志（我实测输出正是 2770 和这个字符串）。之后任何成员在里面建文件，文件组都是 team，配合 umask 002 的 664，同组人人可改；目录 770 则保证组外的人连进都进不来。已有文件记得补一次 `chgrp -R team /srv/shared` 把存量也统一。

## 几个边界

第一，成员加进组后要重新登录才生效，`id` 命令可以确认当前会话的组。第二，umask 002 要在成员的 shell 配置或系统级 profile 里统一设置，服务写共享目录的要在 unit 里写 `UMask=0002`。第三，setgid 对目录有效，对文件是另一回事（以组身份运行），别混淆。第四，更细粒度的权限（某人只读、某人可写）超出了传统权限模型，要用 ACL，`setfacl -d -m g:team:rwx 目录` 的默认 ACL 能让新文件自动带上指定权限，是 setgid 方案的进阶版。

把这套配好，共享目录的权限问题基本就终结了，不用再靠管理员反复 chmod 救火。

延伸阅读：

- [Windows 注册表到底存在哪：Hive 文件、权限与安全的修改方法](https://blogs.yzy15.dpdns.org/windows-registry-hive-permissions-guide/)
- [磁盘明明还有空间却写不进文件：inode 耗尽是怎么回事](https://blogs.yzy15.dpdns.org/linux-inode-exhaustion-disk-full/)
