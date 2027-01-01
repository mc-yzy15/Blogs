---
title: SSH 连接复用：ControlMaster 让跳板机不再慢
date: 2027-01-05 14:30:00
categories: [运维]
tags: [SSH, ControlMaster, 跳板机]
description: 每次 ssh 都重新握手、过跳板机、输验证码？ControlMaster 复用已有连接，后续连接秒开，scp 和 rsync 同样受益。
keywords: SSH ControlMaster, 连接复用, 跳板机, ssh config
---

频繁连同一台服务器时，每次 ssh 都要走完 TCP 连接、密钥交换、认证，过跳板机还要多一跳，体感就是「连一次等两秒」。`ControlMaster` 把第一条连接留作主通道，后续 ssh、scp、rsync 直接复用，几乎瞬间打开，验证码也只需输一次。

## 配置写法

写进 `~/.ssh/config`，对需要复用的主机启用：

```sshconfig
Host prod
  HostName 192.0.2.10
  User deploy
  ControlMaster auto
  ControlPath ~/.ssh/cm-%r@%h:%p
  ControlPersist 10m
```

三个参数各管一件事：`ControlMaster auto` 表示有现成主连接就复用、没有就新建；`ControlPath` 是主连接的套接字文件路径，`%r/%h/%p` 分别展开为用户、主机、端口，避免不同目标撞名；`ControlPersist 10m` 让主连接在最后一个会话退出后再保持 10 分钟，短时间内重连不用重新认证。

本地已用 OpenSSH 9.6 实测解析结果，`ssh -F ssh_config -G prod` 输出确认三项生效：

```text
controlmaster auto
controlpath /root/.ssh/cm-deploy@192.0.2.10:22
controlpersist 600
```

（路径中的家目录按实际用户展开，`10m` 被换算成 600 秒。）

## 使用与排查

配置后正常 `ssh prod` 即可，第一次建主连接，之后秒开。想确认主连接状态用 `ssh -O check prod`，想主动关掉用 `ssh -O exit prod`——改了服务器配置、换了密钥之后记得先 exit，否则旧连接会一直复用旧会话，让你误以为改动没生效。

常见坑有两个。一是 `ControlPath` 太长：Unix 套接字路径有长度上限（约 104 字符），家目录很深时改用 `/tmp/cm-%r@%h:%p` 之类的短路径。二是权限：`~/.ssh` 目录应为 700，套接字文件别让其他用户碰。最后提醒一句，复用连接意味着认证状态被缓存，共用机器上别开 ControlPersist，或者把保持时间压到几分钟。

## 和 ProxyJump 组合，以及安全边界

实际环境里服务器往往在跳板机后面，连接复用和跳板配置可以叠加使用：在目标主机段写 `ProxyJump bastion`，再配上 ControlMaster，第一次连接自动经跳板建主通道，之后直连复用，跳板认证也只做一次。scp、rsync、基于 SSH 的 Git 操作都会自动走复用通道，批量同步文件时提速尤其明显。排查复用问题时记住顺序：先 `ssh -O check prod` 看主连接活着没有，再看 ControlPath 套接字文件是否存在，最后才怀疑服务器。主连接异常时 `ssh -O exit prod` 关掉重建，九成问题这样解决。安全上要拎清边界：复用通道等价于已认证会话，套接字文件被谁拿到，谁就能以你的身份连服务器，所以 ControlPath 必须放在只有自己能访问的目录，共享机器上干脆不要开启；ControlPersist 时间也别贪长，十分钟足够覆盖日常操作间隔，离开工位锁屏是基本习惯。还有一个细节：服务器重启或网络切换后主连接可能半死，表现为连接卡住不动，这时加 `ServerAliveInterval 30` 让客户端定期探活，死连接能及时被发现并重建。把这些配齐，SSH 从「每次都要等」变成「随开随用」，日常运维的体感会有明显差别。

还有一个容易被忽略的收益：连接复用减少了对服务器的认证压力。频繁的短连接在服务器侧会触发连接频率限制，甚至被入侵防御误判为爆破尝试；复用之后认证次数降到原来的零头，日志也清净得多。对需要批量执行远程命令的脚本，这个差别往往直接决定任务是几分钟跑完还是卡在限流上。把 ControlMaster 写进默认配置模板，新机器开箱即用，是那种一次配置、长期受益的典型优化。

延伸阅读：

- [SSH ProxyJump 跳板机配置](https://blogs.yzy15.dpdns.org/ssh-proxyjump-bastion-config/)
