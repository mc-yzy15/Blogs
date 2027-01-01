---
title: 内网机器连不上？用 SSH ProxyJump 跳板机配置一次到位
date: 2027-01-14 09:15:00
categories: [服务器运维]
tags: [SSH, ProxyJump, 跳板机, 内网, 运维]
description: 目标机器在内网只能经跳板机访问，每次手动 ssh 两次又烦又容易错。用 ProxyJump 写进 ~/.ssh/config，一条命令直达，讲清用户、密钥和排障方法。
keywords: SSH ProxyJump, 跳板机, ssh config, 内网访问, 堡垒机
---

很多生产环境的结构是：一台跳板机（堡垒机）有公网地址，真正的业务机器都在内网，只能从跳板机进去。手动操作就是先 ssh 到跳板机，再从跳板机 ssh 到目标机，传文件还要绕两道。SSH 自带的 ProxyJump 能把这件事收进配置文件，之后一条 `ssh inner` 直达，scp、rsync、VS Code 远程也都跟着受益。

## 配置怎么写

在 `~/.ssh/config` 里给跳板机和目标机各写一段，目标机加一行 `ProxyJump` 指向跳板机：

```sshconfig
Host bastion
    HostName 203.0.113.10
    User admin
    IdentityFile ~/.ssh/id_ed25519

Host inner
    HostName 10.0.0.5
    User admin
    ProxyJump bastion
    IdentityFile ~/.ssh/id_ed25519
```

之后 `ssh inner` 会自动先连 bastion，再通过它转发到 10.0.0.5。原理是 SSH 在跳板机上开一个 TCP 转发通道，本地客户端与目标机之间是端到端加密的，跳板机只转发加密流量，看不到会话内容——这点和"登录跳板机再二次 ssh"有本质区别，后者密码和密钥要经过跳板机，前者不用。所以目标机的密钥只放在你本地，不需要拷到跳板机上，这是安全上必须守住的底线。

## 实测时发现的一个坑

我用 `ssh -F config -G inner` 验证配置解析（`-G` 只打印最终生效的配置，不真正连接，排障时非常好用）。第一次我只在 bastion 段写了 `User admin`，inner 段没写，结果解析出的 inner 用户是我本地的当前用户，而不是 admin。也就是说，跳板机的 User 不会传递给目标机，两段要各自写全 User、端口和密钥。把 inner 段补上 `User admin` 后，解析结果正确显示 `hostname 10.0.0.5`、`proxyjump bastion`、`user admin`。

多级跳板也支持，`ProxyJump bastion1,bastion2` 按顺序逐级跳，或者在中间段里再写它自己的 ProxyJump。命令行临时用一次可以 `ssh -J bastion inner`，效果相同。

## 常见排障

连不上时分段验证：先 `ssh bastion` 确认跳板机通，再在跳板机上 `ssh 10.0.0.5` 或 `nc -vz 10.0.0.5 22` 确认内网段通，最后用 `ssh -v inner` 看卡在哪一级。`Connection closed by UNKNOWN port 65535` 这类报错通常是跳板机到目标机的转发被拒，检查跳板机 sshd 的 `AllowTcpForwarding` 是否被关掉——有些堡垒机出于审计要求禁用转发，那就只能走它规定的登录方式，别硬绕。

另外两个习惯：给每段配置起有意义的 Host 别名，半年后你会感谢自己；密钥文件权限保持 600，config 文件 600，权限太宽 SSH 会直接拒绝使用。

配置文件写好之后，建议把常用目标机都登记进去并统一命名规则，比如按环境加前缀，生产、测试、内网各一组，避免连错机器。涉及生产的操作再加一层保险：在 config 里给生产主机单独指定不同的密钥文件，配合跳板机的审计日志，出了问题能追溯是谁在什么时候登的哪台。跳板机本身也要纳入监控和备份，它挂了等于所有内网机器一起失联，单点问题在设计时就要想到，至少准备第二条应急通道并定期验证可用。

延伸阅读：

- [连接报 Cannot assign requested address：TIME_WAIT 把临时端口耗光了](https://blogs.yzy15.dpdns.org/tcp-time-wait-ephemeral-port-exhaustion/)
- [systemd 服务老是假死：Restart 策略和 Watchdog 才是正解](https://blogs.yzy15.dpdns.org/systemd-service-restart-watchdog-guide/)
