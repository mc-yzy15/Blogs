---
title: 上传文件别只看扩展名：用魔数校验真实类型
date: 2027-01-11 20:45:00
categories: [开发实践]
tags: [文件上传, 安全, 魔数, 内容校验]
description: 扩展名和 Content-Type 都可以伪造，文件头部的魔数字节才是真实类型的证据。讲清常见格式的魔数、校验顺序和存储时的隔离措施。
keywords: 文件上传安全, 魔数校验, magic bytes, 扩展名伪造, 上传校验
---

文件上传校验里最常见的写法是查扩展名：只允许 `.jpg`、`.png`。问题是扩展名是文件名的一部分，攻击者把脚本改名成 `shell.jpg` 就绕过去了；`Content-Type` 头同样是客户端自己填的，想写什么写什么。这两个信号都来自不可信的一方，不能作为安全判断依据。

## 魔数：文件自己声明的类型

大多数二进制格式在文件开头有固定的字节序列，叫魔数（magic bytes）。PNG 永远以 `89 50 4E 47` 开头，JPEG 以 `FF D8 FF` 开头，PDF 以 `%PDF` 开头。读取文件前几个字节比对，就能知道它实际是什么：

```python
def sniff(data):
    if data.startswith(b'\x89PNG\r\n\x1a\n'):
        return 'png'
    if data.startswith(b'\xff\xd8\xff'):
        return 'jpeg'
    if data.startswith(b'%PDF'):
        return 'pdf'
    return 'unknown'

print(sniff(b'\x89PNG\r\n\x1a\nrest'))  # png
print(sniff(b'MZ\x90\x00'))             # unknown，MZ 是 Windows 可执行文件
print(sniff(b'%PDF-1.7'))               # pdf
```

实测输出依次是 `png`、`unknown`、`pdf`。注意 `MZ` 开头的是 Windows PE 可执行文件——一个名为 `photo.jpg`、内容以 MZ 开头的文件，就是典型的伪装上传，魔数校验能直接拦下。

## 校验顺序和边界

推荐的顺序是：先限制文件大小（在读入内存之前，靠流式读取计数），再查魔数是否在白名单内，最后才看扩展名是否与魔数一致，不一致直接拒绝。白名单思维很重要：只放行你明确支持的类型，而不是列黑名单拦截危险类型，黑名单永远列不全。

魔数也有局限。它只能证明文件「看起来像」某种格式，构造一个头部合法、后面夹带脚本的 polyglot 文件是可能的。所以校验之外还要有存储隔离：上传文件存到独立目录或对象存储，文件名由服务器重新生成（随机名加校验后的扩展名），绝不用用户传的原名落盘；存储目录禁止脚本执行；对外访问时用附件下载或独立域名，避免上传的 HTML、SVG 在你的域名下被当页面执行。SVG 尤其要小心，它是文本格式没有魔数，里面可以嵌脚本，要么禁用，要么做内容清洗。

图片类上传还有一个更强的办法：用图片库真正解码一遍并重新编码输出，解码失败就拒绝，重新编码能洗掉夹带的附加数据。代价是 CPU，但对头像、附件这类低频上传完全值得。

一句话总结：扩展名和 Content-Type 只能当提示，魔数校验决定放行与否，存储隔离决定出事时的影响范围，三层缺一不可。

延伸阅读：

- [Windows 注册表到底存在哪](https://blogs.yzy15.dpdns.org/windows-registry-hive-permissions-guide/)
- [Docker 把磁盘写满：容器日志轮转](https://blogs.yzy15.dpdns.org/docker-log-rotation-disk-full-guide/)
