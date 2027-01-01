---
title: JWT 明明没过期却被拒：时钟偏差和 leeway 怎么设
date: 2027-01-11 14:30:00
categories: [开发实践]
tags: [JWT, 鉴权, 时钟同步, 安全]
description: 签发方和校验方时钟差几十秒，就会出现刚签发的令牌被判过期或未生效。讲清 exp、nbf、iat 的校验逻辑和 leeway 容忍值的合理设置。
keywords: JWT 过期, clock skew, leeway, exp 校验, 时钟偏差
---

用户刚登录就被踢回登录页，日志里写着令牌已过期，但签发时间明明是刚刚。这类问题十有八九不是代码逻辑错，而是两台机器的时钟对不上：签发方快了 30 秒，校验方按自己的时间算，令牌的过期时间 `exp` 已经落在过去了。

## JWT 的时间字段怎么校验

JWT 的载荷里有三个时间字段，都是 Unix 秒级时间戳：`iat` 是签发时间，`nbf` 是生效时间（在此之前不接受），`exp` 是过期时间（在此之后不接受）。校验方的判断很直白：

```python
now = 1700000000
exp = now - 20          # 签发方时钟快，令牌看起来已过期 20 秒
print(now < exp)        # False，被拒
print(now < exp + 30)   # True，容忍 30 秒偏差后通过
```

实测结果就是这样：不设容忍直接拒绝，设了 30 秒 leeway 就通过。leeway（时钟容忍值）是主流 JWT 库都提供的参数，校验时把 `exp` 往后放宽 leeway 秒、`nbf` 往前放宽 leeway 秒，专门吸收机器之间的时钟误差。

## leeway 设多少

先治根：所有机器开 NTP 同步，正常情况下偏差在毫秒到一秒量级。leeway 是兜底，不是替代品，设 30 到 60 秒足够覆盖偶发的同步漂移。设得太大等于变相延长令牌有效期——leeway 300 秒意味着过期 5 分钟内的令牌还能用，对短有效期令牌（比如 15 分钟）这已经是三分之一的延长，安全模型就被改了。

反方向也一样：校验方时钟慢，令牌 `nbf` 在未来会被判「尚未生效」。排查时先对比两台机器的系统时间，别先盯着代码。

## 顺带把签名校验做对

时间校验之前必须先验签名，否则攻击者改个 `exp` 就能续命。HS256 的签名是对 `header.payload` 两段 base64url 文本做 HMAC：

```python
import base64, hashlib, hmac, json
def b64(x): return base64.urlsafe_b64encode(x).rstrip(b'=')
header = b64(json.dumps({'alg': 'HS256', 'typ': 'JWT'}).encode())
payload = b64(json.dumps({'sub': 'u1', 'exp': exp}).encode())
sig = b64(hmac.new(b'secret', header + b'.' + payload,
                   hashlib.sha256).digest())
token = header + b'.' + payload + b'.' + sig
```

生产环境用成熟库校验并显式指定允许的算法，拒绝 `alg: none`；HS256 用 32 字节以上随机密钥，写死在仓库里的密钥等于没有。

排查顺序：先对时钟，再看 leeway，最后才怀疑令牌本身。

延伸阅读：

- [证书过期才发现续期失败：TLS 到期监控](https://blogs.yzy15.dpdns.org/tls-certificate-expiry-monitoring-guide/)
- [MCP 三原语怎么分工](https://blogs.yzy15.dpdns.org/mcp-tools-resources-prompts-design/)
