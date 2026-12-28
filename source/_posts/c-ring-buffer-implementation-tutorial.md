---
title: C 语言实现环形缓冲区：绕回拷贝、满空判定与所有权
date: 2026-12-29 19:30:00
categories:
  - 编程教程
tags:
  - C语言
  - 数据结构
  - 环形缓冲区
description: 环形缓冲区是流式数据处理的基本功。本文用约 50 行 C 代码实现一个字节环形缓冲区，讲清绕回拷贝为什么要分两段、满和空如何区分。
keywords: C语言, 环形缓冲区, ring buffer, 数据结构教程
---

处理串口数据、音频流、网络包时，你几乎总会需要一个环形缓冲区（ring buffer）：生产者往里写，消费者往外读，写满了就停，读空了就等。它不复杂，但有三个细节最容易写错：绕回时的拷贝、满和空的判定、以及容量到底能不能用满。

下面这份实现约 50 行，我在本地用 `cc -std=c11 -Wall -Wextra -Werror` 编译并跑过，输出附在文末。

## 设计：用 size 计数，而不是靠 head == tail 猜

经典写法只用 head 和 tail 两个下标，这时 head == tail 既可能是空也可能是满，只能浪费一个字节来区分（容量 N 实际只能装 N-1）。多存一个 size 字段就没有这个问题：size == 0 是空，size == cap 是满，容量可以用满。代价是每次读写多维护一个计数器，完全值得。

```c
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
    unsigned char *buf;
    size_t cap, head, tail, size;
} Ring;

int ring_init(Ring *r, size_t cap) {
    r->buf = malloc(cap);
    if (!r->buf) return -1;
    r->cap = cap;
    r->head = r->tail = r->size = 0;
    return 0;
}
```

head 是下一次读的位置，tail 是下一次写的位置，size 是当前存了多少字节。所有权很清楚：buf 由 ring_init 分配，调用者负责在用完后 free(r.buf)。结构体本身不持有其他资源，拷贝结构体等于共享同一块 buf，这一点要在文档里写明，避免双重 free。

## 写入：绕回要分两段拷贝

写入 n 字节时，先截断到剩余空间 cap - size，这是「写不下就少写、返回实际写入数」的语义，调用者靠返回值判断是否需要重试或丢弃。

真正的技巧在拷贝：tail 到缓冲区末尾只剩 first 字节时，第一段先把末尾填满，剩下的 n - first 字节绕回到 buf 开头继续写。用两次 memcpy 就能完成，不需要逐字节循环：

```c
size_t ring_write(Ring *r, const unsigned char *data, size_t n) {
    size_t free_ = r->cap - r->size;
    if (n > free_) n = free_;
    size_t first = r->cap - r->tail;
    if (first > n) first = n;
    memcpy(r->buf + r->tail, data, first);
    memcpy(r->buf, data + first, n - first);
    r->tail = (r->tail + n) % r->cap;
    r->size += n;
    return n;
}
```

注意第二段 memcpy 在 n == first 时长度为 0，memcpy 允许长度为 0（指针仍需有效，这里 data + first 在 n>0 时指向合法位置或末尾之后一位，实践中没问题；严格起见可以在长度为 0 时跳过）。

读取是对称的：从 head 开始，第一段读到末尾，第二段绕回开头：

```c
size_t ring_read(Ring *r, unsigned char *out, size_t n) {
    if (n > r->size) n = r->size;
    size_t first = r->cap - r->head;
    if (first > n) first = n;
    memcpy(out, r->buf + r->head, first);
    memcpy(out + first, r->buf, n - first);
    r->head = (r->head + n) % r->cap;
    r->size -= n;
    return n;
}
```

## 验证：故意制造一次绕回

测试要覆盖的不是顺利情况，而是绕回和写满。容量 8：先写 "hello"（5 字节），读走 3 字节（"hel"，head 移到 3），再写 "world!"（6 字节，剩余空间正好 6），这时 tail 会绕回开头；最后一次读完应该得到 "loworld!"：

```c
int main(void) {
    Ring r;
    if (ring_init(&r, 8)) return 1;
    printf("write=%zu\n", ring_write(&r, (unsigned char *)"hello", 5));
    unsigned char out[16] = {0};
    printf("read=%zu %.*s\n", ring_read(&r, out, 3), 3, out);
    printf("write=%zu\n", ring_write(&r, (unsigned char *)"world!", 6));
    memset(out, 0, sizeof out);
    size_t n = ring_read(&r, out, 16);
    printf("read=%zu %.*s\n", n, (int)n, out);
    free(r.buf);
    return 0;
}
```

实际输出：

```text
write=5
read=3 hel
write=6
read=8 loworld!
```

读出的内容顺序正确，说明两段拷贝和下标更新都对。

## 几个进阶注意点

- **容量取 2 的幂**时，取模可以换成位与（`& (cap - 1)`），在高频路径上更快；但先保证正确性，取模版本在大多数场景足够。
- **单生产者单消费者**场景下，这个结构可以做到无锁：生产者只改 tail 和……注意 size 是双方都改的字段，无锁版本需要改用 head/tail 差值推导 size，并处理内存序。别在没搞清内存模型时随手去掉锁。
- **覆盖式语义**（写满时覆盖最旧数据）适合日志、采样这类「只关心最新」的场景，实现上是写满时同步推进 head。选哪种语义要在接口命名上体现，比如 ring_write_overwrite，不要让调用者猜。

环形缓冲区的价值不在代码量，而在于它把「流」这个概念变成了一个可测试的小模块。写对绕回和满空判定，剩下的就是围绕它组织生产者和消费者了。

## 相关阅读

- [C 语言进阶：从零实现一个哈希表，理解冲突、扩容与内存所有权](https://blogs.yzy15.dpdns.org/c-hash-table-implementation-tutorial/)
- [C 语言动态数组与文件读写教程](https://blogs.yzy15.dpdns.org/c-dynamic-array-file-io-tutorial/)
