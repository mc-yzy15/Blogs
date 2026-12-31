---
title: 证书过期才发现续期失败：TLS 到期监控要查线上而不是查文件
date: 2026-12-31 14:30:00
categories: [服务器运维]
tags: [TLS, 证书, Let's Encrypt, 监控, OpenSSL]
description: 自动续期不等于不会过期。讲清为什么监控要查线上实际出示的证书、用 openssl 一行命令判断剩余天数、以及告警阈值怎么设。
keywords: TLS证书过期, 证书续期监控, openssl checkend, Let's Encrypt, 证书到期告警
---

证书过期是那种“明明配了自动续期，却还是全站红锁”的事故。复盘下来原因通常不是续期工具没跑，而是续期成功了、服务没加载新证书，或者域名解析切走了、验证一直失败而没人看。监控如果只盯着本地证书文件，恰恰会漏掉这两类。

## 查线上出示的证书，不是查磁盘文件

用户连上来的 TLS 握手里，服务器实际出示哪张证书，那张才是要监控的对象。本地文件更新了但 Nginx 没 reload、负载均衡后面的某台机器没同步、CDN 回源证书和边缘证书不是一张，这些情况查文件全是绿的，查线上立刻现形。

用 openssl 一行就能拿到线上证书的到期时间：

```bash
echo | openssl s_client -connect example.com:443 -servername example.com 2>/dev/null \
  | openssl x509 -noout -enddate
```

`-servername` 不能省：一台服务器挂多个域名时，不带 SNI 拿到的可能是默认站点的证书，监控了个寂寞。

## 用 checkend 做阈值判断

`openssl x509 -checkend 秒数` 是为脚本设计的：证书在给定秒数内过期就返回非零退出码。我在本地用一张 10 天有效期的自签证书实测过：

```bash
openssl req -x509 -newkey rsa:2048 -keyout k.pem -out c.pem -days 10 -nodes -subj "/CN=example.test"
openssl x509 -in c.pem -noout -enddate -checkend $((14*86400))
# 输出 Certificate will expire，退出码 1
openssl x509 -in c.pem -noout -checkend $((3*86400))
# 输出 Certificate will not expire，退出码 0
```

把线上证书管道进来，组合成一个可以直接放进 cron 或监控探针的检查：

```bash
#!/bin/sh
# 用法: check-cert.sh example.com 14  （14 天内过期则失败）
host="$1"; days="${2:-14}"
echo | openssl s_client -connect "$host:443" -servername "$host" 2>/dev/null \
  | openssl x509 -noout -checkend $((days*86400)) >/dev/null
```

退出码非零就告警，不用解析日期字符串，也不用担心时区格式。

## 阈值设多少

Let's Encrypt 证书有效期 90 天，续期工具默认在剩余 30 天时尝试续。所以监控阈值要分两级：剩余 21 天还没续上，说明自动续期大概率已经出问题，发普通告警去排查；剩余 7 天，发紧急告警，因为这时人工介入的时间已经不多。只设一个“过期前 3 天”的一级阈值，等于把排查窗口压缩到周末和假期里。

还要监控续期链路本身，而不只是结果：续期定时器上次运行是否成功、验证用的 80 端口或 DNS 记录是否还通、部署钩子（deploy hook）有没有把新证书推到所有机器并 reload。结果监控是兜底，链路监控才是提前量。

## 几个容易漏的点

第一，内部服务、数据库、消息队列之间的 TLS 证书同样会过期，而且往往是自签的长有效期证书，没人记得它存在。把所有证书列一张清单，哪怕是表格，也比靠记忆强。

第二，证书链不完整时浏览器可能靠缓存补齐而暂时正常，换个客户端就报错。监控时顺带验证链完整性，比只看到期时间多一层保障。

第三，告警要发到有人看的地方。证书监控最常见的死法不是没配，而是告警进了没人订阅的邮箱。

延伸阅读：

- [Nginx 反向代理超时别乱改](https://blogs.yzy15.dpdns.org/nginx-proxy-timeout-tuning-guide/)
- [systemd 服务重启与看门狗](https://blogs.yzy15.dpdns.org/systemd-service-restart-watchdog-guide/)
