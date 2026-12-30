---
title: Nginx 反向代理超时别乱改：connect、send、read 三个超时各管一段
date: 2026-12-30 09:20:00
categories: [服务器运维]
tags: [Nginx, 反向代理, 超时, 502, 504]
description: 504 不等于把所有超时调大。讲清 proxy_connect_timeout、proxy_send_timeout、proxy_read_timeout 各自管哪一段，以及怎么从日志判断该改哪一个。
keywords: Nginx超时, proxy_read_timeout, 504 Gateway Timeout, 反向代理调优
---

线上出现 504，第一反应往往是把 Nginx 的超时全部改成 600 秒。这么做偶尔能“治好”，更多时候只是把故障藏起来：请求在上游堆积，连接被占满，最后从单个接口慢变成整站不可用。Nginx 反向代理其实有三个不同的超时，分别管连接、发送、读取三段，改错了没有用，改对了也只该改那一个。

## 三个超时分别管什么

`proxy_connect_timeout` 管 Nginx 与上游建立 TCP 连接的等待时间，默认 60 秒。注意它受操作系统 TCP 连接超时约束，设得比系统还大并不会真的等那么久。这一段超时通常意味着上游没监听、防火墙丢包、或者上游 accept 队列满了。正常内网连接应该是毫秒级，如果这里经常超时，问题在网络或上游进程状态，不在超时数值。把它设成 5 秒左右反而更健康：连不上就快速失败，配合 upstream 的重试或备用节点，比让用户干等一分钟强。

`proxy_send_timeout` 管 Nginx 把请求发送给上游时、两次写操作之间的间隔，默认 60 秒。它不是整个请求的发送总时长，而是“多久没写出去一点数据”就放弃。上传大文件、上游处理慢导致接收缓冲区满时，会撞上它。

`proxy_read_timeout` 是最常被改的，管 Nginx 等待上游响应时、两次读操作之间的间隔，默认同样 60 秒。关键细节：它也是间隔超时，不是总时长。流式响应（比如 SSE、LLM 的流式输出）只要持续有数据到达，就不会触发；反过来，一个接口先算 90 秒再一次性返回，哪怕总时长不算离谱，也会在 60 秒处被 Nginx 断开，返回 504。

## 先看日志，再决定改哪个

Nginx error log 里三段超时的报错长得不一样。连接阶段是 `upstream timed out (110: Connection timed out) while connecting to upstream`；读取阶段是 `while reading response header from upstream` 或 `while reading upstream`。先定位是哪一段，再动手。

还要分清 502 和 504：504 是等超时了，502 是上游直接断开或返回了无效响应。上游进程崩溃重启、PHP-FPM 的 `request_terminate_timeout` 先杀了请求、容器 OOM 被杀，这些都是 502，改 Nginx 超时毫无作用。

## 合理的改法

第一，只给确实慢的 location 单独放宽，不要全局改。报表导出、模型推理这类接口单独建 location，把 `proxy_read_timeout` 设到业务能接受的上限，并同时在应用层设自己的超时，让应用先于 Nginx 返回明确错误，而不是被中间层粗暴断开。

第二，流式接口要关缓冲。`proxy_buffering off` 配合合适的 read 超时，数据才能实时到达客户端；否则 Nginx 攒够缓冲区才转发，客户端看到的是“卡住然后一口气喷出来”，还可能误判超时。

第三，客户端侧也有超时。浏览器、SDK、负载均衡每一层都有自己的等待上限，只改 Nginx 一层，用户照样在更外层先断开。改之前把整条链路的超时列出来，从内到外逐层放大，内层最先超时并返回可读错误。

第四，超时调大要配并发上限。一个请求占一个上游连接等 10 分钟，100 个这样的请求就能把上游拖死。对慢接口做限流和并发控制，比无条件放宽超时重要得多。

## 一个最小示例

```nginx
location /api/report/ {
    proxy_pass http://backend;
    proxy_connect_timeout 5s;
    proxy_send_timeout 60s;
    proxy_read_timeout 300s;
    proxy_buffering off;
}
```

连接快速失败，读取给足时间，范围只限这个路径。改完 `nginx -t` 校验再 reload，不要直接 restart 断现有连接。

说到底，超时数值是业务承诺：你愿意让用户等多久，就设多久，并保证上游在这段时间内要么返回结果、要么返回错误。把所有超时无脑调大，等于放弃这个承诺。

## 相关阅读

- [LLM API 网关的限流与重试](https://blogs.yzy15.dpdns.org/llm-api-gateway-rate-limit-retry/)
- [PostgreSQL shared_buffers 不是越大越好](https://blogs.yzy15.dpdns.org/postgresql-shared-buffers-tuning-myths/)
