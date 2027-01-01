---
title: 让 LLM 稳定输出 JSON：校验和重试比提示词里写"只输出 JSON"管用
date: 2027-01-01 14:30:00
categories: [AI工程]
tags: [LLM, JSON, 结构化输出, 校验, Agent]
description: 提示词里反复强调只输出 JSON 仍然会翻车。可靠做法是三层：能用结构化输出就用、本地做 schema 校验、失败把错误喂回去重试，并给重试设上限。
keywords: LLM结构化输出, JSON Schema, 输出校验, 重试, function calling
---

把 LLM 的输出接进程序，最常见的翻车现场：模型在 JSON 前面加一句"好的，结果如下"，或者把数字写成字符串，或者字段名少个下划线。提示词里把"只输出 JSON，不要解释"写三遍，翻车率从 5% 降到 2%，然后就降不动了。剩下的 2% 要靠工程手段兜底。

## 第一层：优先用平台的结构化输出

主流 API 现在都提供结构化输出或工具调用（function calling）：把 JSON Schema 传进去，服务端约束模型只能按 schema 生成。能用就用，这是把格式问题从概率问题变成确定性问题的唯一办法。自己拼提示词要求 JSON，是没有这个能力时的退路。

但要注意，schema 约束的是结构，不是语义。字段类型对了，值域照样可能离谱：评分要求 0 到 100，模型给出 999，schema 里没写 maximum 就拦不住。所以第二层不能省。

## 第二层：本地校验，含值域

```python
import json, re

def parse_score(text):
    m = re.search(r"\{.*\}", text, re.S)
    if not m:
        raise ValueError("no json object found")
    d = json.loads(m.group(0))
    assert isinstance(d["score"], int) and 0 <= d["score"] <= 100
    assert isinstance(d["reason"], str) and d["reason"]
    return d
```

这段我实测过：带前后缀文字的输出能正确提取，`score=999` 会被值域断言拦下。生产里把 assert 换成 pydantic 或 jsonschema 校验，错误信息要具体到字段，后面重试要用。提取 JSON 时用正则截取首尾大括号只是兜底，嵌套结构复杂时优先找代码块标记或直接要求平台结构化输出。

## 第三层：把错误喂回去重试

校验失败不要原样重发同一个请求，那大概率得到同样的错误。把校验错误拼回对话："你上次的输出 score=999，超出 0-100 范围，请修正后重新输出完整 JSON。"模型对具体错误的修正成功率远高于盲重试。重试上限设 2 到 3 次，超了就走降级路径：返回默认值、标记人工处理、或者换更强的模型，而不是无限循环烧额度。

还有两个成本细节。一是重试时温度调低，格式任务不需要创造性，低温输出更守规矩。二是把校验失败率打进监控：某个字段长期失败率高，说明 schema 设计或提示词有问题，比如字段名和模型预训练里的常见命名冲突，改名往往比加强调管用。

## 小结

顺序是：平台结构化输出打底，本地 schema 加值域校验兜底，错误回喂重试收尾，监控失败率做长期优化。提示词里那句"只输出 JSON"可以留着，但它只是四层里最弱的一层。

延伸阅读：

- [MCP 三原语怎么分工](https://blogs.yzy15.dpdns.org/mcp-tools-resources-prompts-design/)
- [LLM 前缀缓存实战](https://blogs.yzy15.dpdns.org/llm-prompt-cache-prefix-design/)
