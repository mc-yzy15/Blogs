---
title: Python dataclasses 实战：少写样板代码，避开可变默认值
date: 2027-01-05 09:15:00
categories: [Python]
tags: [Python, dataclasses, 数据建模]
description: dataclasses 自动生成构造、比较和 repr。讲清 field(default_factory)、frozen、slots 三个最常用也最容易踩坑的点。
keywords: Python dataclasses, default_factory, frozen dataclass, slots
---

写一个只装数据的类，传统写法要手写 `__init__`、`__repr__`、`__eq__`，字段一多就又臭又长。`dataclasses` 把这些样板代码自动生成，你只需要声明字段和类型。下面三个点是实战中最常用、也最容易踩坑的。

## 一、可变默认值必须用 default_factory

列表、字典这类可变对象不能直接写成默认值，否则所有实例共享同一份，改一个全变。正确写法是 `field(default_factory=list)`，每个实例新建一份。本地已实测（Python 3.12.3）：

```python
from dataclasses import dataclass, field

@dataclass
class Task:
    name: str
    tags: list = field(default_factory=list)

a, b = Task("a"), Task("b")
a.tags.append("x")
print(a, b)
# Task(name='a', tags=['x']) Task(name='b', tags=[])
```

注意 `b.tags` 没有被污染，这正是 default_factory 的作用。直接写 `tags: list = []` 时 Python 会直接报错拦截，算是帮你避开了一个经典坑。

## 二、frozen=True 让对象不可变

配置对象、坐标、金额这类不该被改的值，加上 `frozen=True` 后赋值会抛异常，同时对象变得可哈希，可以放进 set 或当字典 key。不可变对象在并发和缓存场景里能省掉大量防御性拷贝。代价是「修改」要通过 `dataclasses.replace(obj, field=新值)` 生成新对象，这反而让数据流更清晰。

## 三、slots=True 省内存、提速度

Python 3.10 起 `@dataclass(slots=True)` 会用 `__slots__` 存储字段，实例不再有 `__dict__`。字段少但实例多（比如一次加载几十万条记录）时，内存占用明显下降，属性访问也更快。代价是不能动态加新属性，也不能用多重继承的某些组合——数据类本来就不该这么用。

## 什么时候不用 dataclass

需要复杂校验逻辑时，在 `__post_init__` 里做校验即可；但如果校验规则很多、还要序列化成 JSON 并对外提供接口，那就该考虑专门的校验库。dataclass 的定位是「轻量数据容器」：内部传递、配置、返回值用它正好，别把它硬撑成全能框架。记住三件套——default_factory、frozen、slots，日常场景基本够用。

## 校验与转换：__post_init__ 和 asdict

dataclass 不做类型校验，传错类型照样能构造成功，错误会拖到使用时才爆。需要在构造期拦截时，用 `__post_init__` 做轻量校验：检查数值范围、字符串非空、字段间的一致性，不合法直接抛 `ValueError`。这比在每个使用处重复判断干净得多。需要注意，frozen 对象在 `__post_init__` 里给字段赋值要用 `object.__setattr__` 绕过冻结，常见场景是把传入的列表转成元组、把字符串规范化。转换方面，`dataclasses.asdict(obj)` 能递归转成字典，方便打日志和序列化；反向从字典构造则直接 `Task(**data)`，但要先过滤掉多余键，否则会报错。还有两个参数值得知道：`field(repr=False)` 让敏感字段不出现在 repr 里，打日志时不会泄露令牌；`field(compare=False)` 让某个字段不参与相等比较，比如缓存字段或时间戳。把这些组合起来，dataclass 就能覆盖绝大多数内部数据建模场景：声明字段、构造期校验、不可变、易转换，代码量只有手写类的一小半，出错面也小得多。

最后说一个选型判断：如果类的主要职责是装数据、传递数据，用 dataclass；如果主要职责是行为和状态机，普通类更合适，硬套 dataclass 反而别扭。团队内统一约定也很重要，比如内部数据对象一律 frozen 加 slots，配置对象额外做构造期校验，约定写进代码规范后，新人不用每次纠结写法，评审时也少一类争论。工具的价值一半在功能，一半在形成共识。

延伸阅读：

- [LLM 结构化输出校验与重试](https://blogs.yzy15.dpdns.org/llm-structured-output-validation-retry/)
