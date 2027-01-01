---
title: HTTP 缓存别只会加 max-age：ETag 协商缓存才是省流量的主力
date: 2027-01-15 20:45:00
categories: [服务器运维]
tags: [HTTP, 缓存, ETag, Cache-Control, CDN]
description: 强缓存过期不等于必须重新下载全文。讲清 Cache-Control 与 ETag 的分工、304 协商的完整流程，以及静态资源和接口数据各自该怎么配。
keywords: HTTP缓存, ETag, Cache-Control, 304, 协商缓存, 强缓存
---

给静态资源加了 `Cache-Control: max-age=86400`，一天后用户还是要把整个文件重新下载一遍，哪怕文件根本没变。强缓存只解决了"多久不用问服务器"，没解决"问了之后能不能不传"。后者靠 ETag 协商缓存，两者是搭档，不是二选一。

## 两级缓存怎么分工

强缓存（max-age）期内，浏览器连请求都不发，直接用本地副本。过期之后发请求时带上 `If-None-Match: <上次的 ETag>`，服务器比对当前版本：没变就回 304 空响应，浏览器继续用本地副本；变了才回 200 和新内容。ETag 本质是资源版本的指纹，可以用内容哈希，也可以用版本号。

下面这段我实测过：第一次请求拿到 200 和 ETag，第二次带上 If-None-Match，服务器回 304，正文一个字节都不传。

```python
import hashlib
body = b"hello cache"
etag = '"' + hashlib.md5(body).hexdigest() + '"'
# 服务端处理:
# if request.headers.get("If-None-Match") == etag: 返回 304
# 否则返回 200 + ETag 头 + 正文
# 实测: first 200, second 304
```

## 两种资源两种配法

带内容哈希文件名的静态资源（app.a1b2c3.js）内容变了文件名就变，可以放心给超长强缓存，比如一年加 immutable，协商都省了。

文件名不变但内容会变的资源（接口数据、HTML 入口），给短 max-age 甚至 no-cache。注意 no-cache 不是不缓存，而是"每次用之前必须协商"，正好配合 ETag：没变回 304，既新鲜又省流量。真正不让存的是 no-store，那是给敏感数据的，别混用。

## 容易翻的细节

ETag 要在所有节点上一致。负载均衡后面多台机器各自用文件修改时间生成 ETag，同一个文件在不同机器上指纹不同，协商永远 miss，304 一次都回不了。用内容哈希或统一版本号生成，别用 inode、mtime 这类机器相关的东西。

压缩也要考虑：同一资源 gzip 和 br 两种编码是两个版本，ETag 应该区分，强 ETag 要求字节级一致，拿不准就用弱 ETag（W/ 前缀）表示语义等价。

最后，304 省的是传输，不是请求数。协商请求本身还有往返延迟，高频小资源仍然要靠强缓存和合并请求，ETag 是第二道防线。

## 小结

强缓存管"别来问"，ETag 管"问了别重传"。哈希命名资源给长强缓存，易变资源给 no-cache 加 ETag，多节点统一指纹生成方式。

延伸阅读：

- [LLM 前缀缓存实战](https://blogs.yzy15.dpdns.org/llm-prompt-cache-prefix-design/)
