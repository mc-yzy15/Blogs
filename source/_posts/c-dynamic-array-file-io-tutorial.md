---
title: C 语言进阶：自己实现动态数组，并把数据存进文件
date: 2026-12-21 09:50:00
categories: 技术教程
tags:
  - C语言
  - 动态数组
  - 文件读写
  - 内存管理
description: C 语言进阶教程：用 malloc/realloc 实现可扩容的动态数组，再用 fopen/fwrite 把数据持久化到文件，全部代码经 gcc 编译运行验证。
keywords: C语言动态数组, realloc, malloc, 文件读写, C语言进阶
---

学完变量、循环和指针之后，C 语言新手最常卡住的问题是：数组长度写死了，用户要存 1000 个数怎么办？答案是动态数组——需要多少内存，运行时再向系统要。本文带你从零实现一个，并顺手把数据存进文件、再读回来。所有代码都用 `gcc -std=c11 -Wall -Wextra` 编译运行验证过。

## 为什么固定数组不够用

`int a[100];` 在编译时就定死了大小：存 101 个数就越界，存 3 个数又浪费。真实程序里数据量往往运行时才知道，所以要把内存申请推迟到运行时，这就是 `malloc` 家族的用途。

## 第一步：动态数组结构体

动态数组需要记住三件事：数据在哪、已存几个、总共能存几个。

```c
#include <stdio.h>
#include <stdlib.h>

typedef struct {
    int *data;    /* 指向堆内存 */
    size_t len;   /* 已存元素个数 */
    size_t cap;   /* 当前容量 */
} IntVec;

int vec_push(IntVec *v, int x) {
    if (v->len == v->cap) {
        size_t ncap = v->cap ? v->cap * 2 : 4;
        int *p = realloc(v->data, ncap * sizeof *p);
        if (!p) return -1;          /* 申请失败，原数据还在 */
        v->data = p;
        v->cap = ncap;
    }
    v->data[v->len++] = x;
    return 0;
}

int main(void) {
    IntVec v = {0};                 /* data=NULL, len=0, cap=0 */
    for (int i = 1; i <= 5; i++)
        if (vec_push(&v, i * i) != 0) return 1;
    for (size_t i = 0; i < v.len; i++)
        printf("%d%s", v.data[i], i + 1 == v.len ? "\n" : " ");
    free(v.data);                   /* 用完必须释放 */
    return 0;
}
```

编译运行：

```bash
gcc -std=c11 -Wall -Wextra -o dyn dyn.c
./dyn
# 输出：1 4 9 16 25
```

三个细节值得记牢：

1. **扩容翻倍，而不是加一。** 每次满了就把容量翻倍，平均下来每次插入的成本接近常数；如果每次只加一个位置，存 n 个数要搬 n²/2 次数据。
2. **`realloc` 的返回值先接住再赋值。** 直接写 `v->data = realloc(v->data, ...)`，一旦失败返回 NULL，原指针就丢了，内存泄漏且数据全丢。先用临时变量 `p` 接，确认成功再更新。
3. **`realloc(NULL, n)` 等价于 `malloc(n)`**，所以第一次插入不用特殊处理，结构体零初始化即可。

## 第二步：把数组存进文件

数据只在内存里，程序一退出就没了。用二进制方式写入最简单：先写元素个数，再写全部元素。

```c
int vec_save(const IntVec *v, const char *path) {
    FILE *f = fopen(path, "wb");
    if (!f) return -1;
    fwrite(&v->len, sizeof v->len, 1, f);
    fwrite(v->data, sizeof *v->data, v->len, f);
    fclose(f);
    return 0;
}

int vec_load(IntVec *v, const char *path) {
    FILE *f = fopen(path, "rb");
    if (!f) return -1;
    size_t len = 0;
    if (fread(&len, sizeof len, 1, f) != 1) { fclose(f); return -1; }
    int *p = malloc(len * sizeof *p);
    if (!p) { fclose(f); return -1; }
    if (fread(p, sizeof *p, len, f) != len) {
        free(p); fclose(f); return -1;
    }
    free(v->data);
    v->data = p; v->len = len; v->cap = len;
    fclose(f);
    return 0;
}
```

要点：`"wb"`/`"rb"` 的 `b` 表示二进制模式，在 Windows 上尤其不能省，否则换行符会被擅自转换、数据损坏；每次 `fread` 都要检查返回值，文件被截断时读到的个数会少于预期，不检查就会拿未初始化内存当数据用。

二进制格式的缺点是跨机器不通用（字节序、类型大小可能不同），自己存自己读没问题；要交换数据就改文本格式，用 `fprintf`/`fscanf` 逐行写，慢一点但人能看懂。

## 常见错误清单

- 申请后不判 NULL，内存不足时直接崩溃；
- `free` 之后还用旧指针（悬垂指针），释放后顺手置 `v->data = NULL`；
- 同一块内存 `free` 两次；
- 扩容时把字节数算错：`ncap * sizeof *p` 里的 `sizeof *p` 是元素大小，漏乘是最经典的越界来源。

把这三件事——翻倍扩容、临时变量接 realloc、检查每次读写返回值——养成习惯，你的 C 程序稳定性会立刻上一个台阶。

## 延伸阅读

- [C 语言入门教程：从装环境到指针](/c-language-beginner-guide/)
- [拆解 CSDN 的 AI 水文套路，给出真正可用的本地大模型方案](/csdn-ai-water-posts-local-llm/)
