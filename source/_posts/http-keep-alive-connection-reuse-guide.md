---
title: HTTP 连接复用实测：keep-alive 省下的不只是握手时间
date: 2027-01-07 20:45:00
categories: [后端开发]
tags: [HTTP, keep-alive, 连接复用, 性能]
description: 每次请求新建连接，握手和 TLS 协商的开销全算在延迟里。本文用本地实测讲清 keep-alive 的复用条件、连接池参数和容易踩的坑。
keywords: HTTP keep-alive, 连接复用, 连接池, requests Session, 性能优化
---

调用外部接口时，每次请求都新建 TCP 连接，等于每次都付一遍握手、慢启动，HTTPS 还要加 TLS 协商的往返。接口本身 20 毫秒，连接开销能占掉大半。keep-alive 让同一条连接连续发多个请求，是最便宜的延迟优化之一，但前提是真的复用了。

## 本地实测：复用长什么样

用标准库起一个本地服务，同一连接连发三个请求：

```python
import http.client
c = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
for i in range(3):
    c.request("GET", "/")
    r = c.getresponse()
    print(i, r.status, r.read(), "will_close", r.will_close)
```

实测三个请求全部成功且 `will_close` 均为 False，说明连接被复用。注意服务端要支持 HTTP/1.1 并正确返回 `Content-Length`，否则客户端不知道响应在哪结束，只能关连接——我第一次实测时服务端默认 HTTP/1.0，`will_close` 就是 True，复用根本没发生。自己写服务时这是个隐蔽的坑。

## 复用失效的常见原因

第一，每次请求新建客户端对象。用 requests 就复用同一个 `Session`，用 httpx 就复用同一个 `Client`，在循环里 `requests.get` 是最常见的浪费。第二，响应体没读完就发下一个请求，连接会被丢弃。第三，服务端或中间代理主动关连接：看响应头里的 `Connection: close`，以及代理的空闲超时设置。第四，连接池太小，并发一上来就排队等连接，表现为延迟毛刺。

## 连接池参数怎么定

池大小按并发量定：同时在飞的请求有多少，池至少多大，再留一点余量。空闲连接回收时间要小于服务端或代理的空闲超时，否则会拿到已被对方关闭的连接，报连接重置——这类偶发报错十有八九是这么来的。给请求设好超时、失败可重试的接口做有限重试，复用才稳。

验证是否真复用，别看配置，看证据：抓包或看服务端连接数，请求量涨而连接数基本不变，就是复用生效了。

延伸阅读：

- [TCP TIME_WAIT 与临时端口耗尽](https://blogs.yzy15.dpdns.org/tcp-time-wait-ephemeral-port-exhaustion/)
- [Nginx 反向代理超时调优](https://blogs.yzy15.dpdns.org/nginx-proxy-timeout-tuning-guide/)
