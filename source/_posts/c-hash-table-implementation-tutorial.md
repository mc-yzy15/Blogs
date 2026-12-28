---
title: C 语言进阶：从零实现一个哈希表，理解冲突、扩容与内存所有权
date: 2026-12-28 15:00:00
categories: 技术教程
tags:
  - C语言
  - 哈希表
  - 数据结构
  - 内存管理
description: C 语言进阶教程：用链地址法从零实现字符串到整数的哈希表，讲清哈希函数、冲突处理、删除与内存释放，全部代码经 gcc 编译运行验证。
keywords: C语言哈希表, 链地址法, djb2, 数据结构, C语言进阶
---

动态数组解决「按下标存取」，但真实程序里更常见的需求是「按名字存取」：配置项、单词计数、缓存索引。如果每次查找都把数组从头扫到尾，数据量一大就慢得没法用。哈希表就是为此而生：把键算成一个下标，直接跳到对应位置，平均查找时间接近常数。本文用 C 从零实现一个字符串到整数的哈希表，所有代码都用 `gcc -std=c11 -Wall -Wextra -Werror` 编译运行验证过。

## 核心思想：哈希函数 + 桶

哈希表内部其实还是一个数组，每个位置叫一个「桶」。存入时，用哈希函数把键（比如字符串 `"apple"`）算成一个整数，再对桶数取模，得到它该去的桶号；查找时重复同样的计算，直接去那个桶里找，不用扫描全表。

哈希函数的要求是：同样的输入永远得到同样的输出，且不同输入尽量均匀分散。本文用经典的 djb2 算法：初始值 5381，每读一个字符就 `h = h * 33 + c`。它简单、分布不错，足够教学和一般用途；但它不是密码学哈希，绝不能用来存密码。

麻烦在于冲突：两个不同的键可能算出同一个桶号。处理冲突的主流方法有两种——开放地址法（在数组里找下一个空位）和链地址法（每个桶挂一条链表）。本文用链地址法，因为实现直观、删除简单。

## 完整实现

```c
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define TABLE_SIZE 64

typedef struct Entry {
    char *key;
    int value;
    struct Entry *next;
} Entry;

typedef struct {
    Entry *buckets[TABLE_SIZE];
    size_t count;
} HashTable;

static unsigned long hash_str(const char *s) {
    unsigned long h = 5381;              /* djb2 */
    int c;
    while ((c = (unsigned char)*s++) != 0)
        h = h * 33 + (unsigned long)c;
    return h;
}

static char *xstrdup(const char *s) {
    size_t n = strlen(s) + 1;
    char *p = malloc(n);
    if (p) memcpy(p, s, n);
    return p;
}

/* 返回 0 成功，-1 内存不足 */
int ht_put(HashTable *ht, const char *key, int value) {
    size_t idx = hash_str(key) % TABLE_SIZE;
    for (Entry *e = ht->buckets[idx]; e; e = e->next) {
        if (strcmp(e->key, key) == 0) { e->value = value; return 0; }
    }
    Entry *e = malloc(sizeof *e);
    if (!e) return -1;
    e->key = xstrdup(key);
    if (!e->key) { free(e); return -1; }
    e->value = value;
    e->next = ht->buckets[idx];          /* 头插法 */
    ht->buckets[idx] = e;
    ht->count++;
    return 0;
}

/* 找到返回 1 并写入 *out，否则返回 0 */
int ht_get(const HashTable *ht, const char *key, int *out) {
    size_t idx = hash_str(key) % TABLE_SIZE;
    for (Entry *e = ht->buckets[idx]; e; e = e->next) {
        if (strcmp(e->key, key) == 0) { *out = e->value; return 1; }
    }
    return 0;
}

int ht_delete(HashTable *ht, const char *key) {
    size_t idx = hash_str(key) % TABLE_SIZE;
    Entry **pp = &ht->buckets[idx];
    while (*pp) {
        if (strcmp((*pp)->key, key) == 0) {
            Entry *dead = *pp;
            *pp = dead->next;
            free(dead->key);
            free(dead);
            ht->count--;
            return 1;
        }
        pp = &(*pp)->next;
    }
    return 0;
}

void ht_free(HashTable *ht) {
    for (size_t i = 0; i < TABLE_SIZE; i++) {
        Entry *e = ht->buckets[i];
        while (e) { Entry *next = e->next; free(e->key); free(e); e = next; }
        ht->buckets[i] = NULL;
    }
    ht->count = 0;
}

int main(void) {
    HashTable ht = {0};
    ht_put(&ht, "apple", 3);
    ht_put(&ht, "banana", 5);
    ht_put(&ht, "apple", 10);            /* 覆盖旧值 */
    int v;
    printf("apple=%d\n", ht_get(&ht, "apple", &v) ? v : -1);
    printf("banana=%d\n", ht_get(&ht, "banana", &v) ? v : -1);
    printf("missing=%d\n", ht_get(&ht, "cherry", &v));
    printf("deleted=%d count=%zu\n", ht_delete(&ht, "banana"), ht.count);
    ht_free(&ht);
    return 0;
}
```

运行输出：

```text
apple=10
banana=5
missing=0
deleted=1 count=2
```

## 三个设计决定，值得想清楚

**第一，键要拷贝，不要只存指针。** `ht_put` 里用 `xstrdup` 把键复制一份存进表里。如果只存调用方传进来的指针，调用方之后改了或释放了那块内存，表里的键就成了悬空指针——这是 C 程序里最隐蔽的 bug 来源之一。原则是：谁负责释放，谁就拥有所有权；哈希表既然要在 `ht_free` 时释放键，就必须自己拷贝。

**第二，查找失败和值为 0 必须能区分。** `ht_get` 用返回值表示「找到没有」，用出参 `*out` 传值。如果图省事直接返回 int，存进去的 0 和「没找到」就分不清了。C 标准库里 `strtol`、`fgets` 都是这个路数：状态和数据分开传。

**第三，删除用指向指针的指针。** `Entry **pp` 让删除头节点和中间节点走同一套代码，不需要特判「是不是链表头」。这个技巧在所有链表操作里都适用，值得练到形成肌肉记忆。

另外注意 `hash_str` 里把 `char` 转成 `unsigned char` 再参与运算：`char` 在多数平台上是有符号的，遇到高位为 1 的字节（比如中文 UTF-8 的每个字节）会变成负数，符号扩展后哈希值就乱了。处理字节流时先转无符号，是个好习惯。

## 这个实现缺什么

教学版和生产版的差距主要在三处：

- **扩容**：桶数固定 64，存几万个键后每条链表都很长，退化成线性查找。生产实现会在负载因子（元素数/桶数）超过阈值（常见 0.75）时把桶数翻倍并重新散列全部元素；
- **抗攻击**：djb2 是确定性的，攻击者可以构造大量冲突键把表打成链表（哈希洪泛攻击）。对外服务的哈希表要用带随机种子的哈希；
- **通用性**：这里键固定字符串、值固定 int。通用实现要用 `void*` 加回调函数，或者用宏生成类型专属版本。

理解了链地址法，再看 Python 的 dict、Java 的 HashMap 就都是同一套骨架，只是扩容策略和冲突处理细节不同。

## 小结

哈希表 = 数组 + 哈希函数 + 冲突处理。写 C 实现时，真正的功夫不在算法，而在所有权：键拷贝、失败路径释放、整表释放。把这三件事做对，你就摸到了 C 语言数据结构的核心。

## 练手扩展

想把这个实现再往前推一步，可以依次做三个练习：第一，给表加上扩容——元素数超过桶数的四分之三时，分配两倍大的桶数组并把所有条目重新散列，观察扩容前后查找耗时的变化；第二，把值类型换成结构体指针，练习所有权转移的约定该怎么写进函数注释；第三，用同一套代码统计一篇文章的词频，这正是哈希表最经典的应用，顺便能体会键拷贝在长文本场景下的内存开销。三个练习做完，你对哈希表的理解就从「会写」变成「会用」了。

站内延伸阅读：

- [C 语言进阶：自己实现动态数组，并把数据存进文件](/c-dynamic-array-file-io-tutorial/)
- [C 语言入门指南：从环境搭建到第一个程序](/c-language-beginner-guide/)
