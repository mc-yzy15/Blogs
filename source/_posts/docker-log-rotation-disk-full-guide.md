---
title: Docker 把磁盘写满的经典剧情：容器日志轮转要在建容器之前配
date: 2026-12-31 20:45:00
categories: [服务器运维]
tags: [Docker, 日志轮转, 磁盘, json-file, 运维]
description: Docker 默认 json-file 日志不轮转，一个话痨容器就能吃光磁盘。讲清全局与单容器两种配法、为什么改完要重建容器、以及存量大日志怎么安全处理。
keywords: Docker日志轮转, max-size, max-file, 磁盘写满, daemon.json, 容器日志
---

磁盘告警，`df -h` 一看根分区 100%，`du` 一层层追下去，最后发现是 `/var/lib/docker/containers/` 下面某个容器的 `*-json.log` 有几十 GB。这几乎是每个自建服务器的人都经历过一次的剧情，根源只有一句话：Docker 默认的 json-file 日志驱动不做轮转，容器活多久，日志长多久。

## 先算一笔账

轮转参数就两个：`max-size` 是单个日志文件上限，`max-file` 是保留几个。最坏占用 = 两者乘积。`10m × 3` 就是每个容器最多 30MB，二十个容器封顶 600MB，心里有数。反过来，不设上限时，一个每秒打十行日志的服务，一天就是几百 MB，几个月吃掉整块盘毫不奇怪。

## 两种配法，优先全局

全局配法改 `/etc/docker/daemon.json`，之后新建的容器全部生效：

```json
{
  "log-driver": "json-file",
  "log-opts": {
    "max-size": "10m",
    "max-file": "3"
  }
}
```

这段 JSON 我用 Python 的 json 解析验证过语法无误。改完要重启 Docker 守护进程才生效，重启会连带重启容器（除非开了 live-restore），挑低峰期做。

单容器配法适合个别话痨服务，Compose 里写在服务下面：

```yaml
services:
  app:
    image: your-app:latest
    logging:
      driver: json-file
      options:
        max-size: "10m"
        max-file: "3"
```

命令行则是 `docker run --log-opt max-size=10m --log-opt max-file=3`。

## 最容易踩的坑：改了不生效

日志配置是在容器创建时定死的。改了 daemon.json 或 Compose 文件，已经在跑的容器不会自动套用，必须重建容器（Compose 是 `docker compose up -d` 触发重建，注意确认它真的重建了，而不是因为配置没变化被跳过）。验证方法：`docker inspect 容器名 --format '{{.HostConfig.LogConfig}}'`，看 max-size 是否出现在输出里。

第二个坑是存量大日志的处理。直接 `rm` 掉正在被写的 json.log 文件，磁盘空间不会立刻释放——文件被进程持有，删除只是摘了目录项，要等容器重启才真正回收。正确做法是截断：`truncate -s 0 /var/lib/docker/containers/<id>/<id>-json.log`，空间立刻回来，容器也不用停。截断前先确认这份日志没有留存价值，或者先拷一份走。

## 轮转之外的三件事

第一，应用自己别无节制打日志。DEBUG 级别开在生产、每个请求打全量报文，轮转只是止血。日志量本身应该有预算。

第二，磁盘监控要带趋势告警。只在 90% 时告警，留给你的反应时间取决于写入速度；按“预计几天写满”告警，或者对 docker 目录单独设容量阈值，都比根分区百分比更早。

第三，长期留存的日志不要只靠容器本地文件。需要审计或排查历史问题，就把日志发到集中式系统，容器本地只保留短期缓冲，轮转参数就可以设得更小。本地日志的定位是“最近几小时发生了什么”，不是档案库。

把全局轮转配上、存量容器逐个重建验证一遍，这个问题就从“迟早爆一次”变成“封顶 600MB 的已知项”，这是性价比最高的运维动作之一。

延伸阅读：

- [Windows 注册表到底存在哪](https://blogs.yzy15.dpdns.org/windows-registry-hive-permissions-guide/)
- [拆解 CSDN 的 RAG 水文套路](https://blogs.yzy15.dpdns.org/csdn-ai-water-rag-tutorial-reality/)
