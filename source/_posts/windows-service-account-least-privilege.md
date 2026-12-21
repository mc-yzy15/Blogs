---
title: Windows 服务账户别乱选：LocalSystem、NetworkService 与虚拟服务账户
date: 2026-12-21 10:40:00
categories: Windows
tags:
  - Windows
  - 服务账户
  - 权限
  - 系统原理
description: Windows 服务默认跑在 LocalSystem 是常见安全隐患。本文讲清 LocalSystem、LocalService、NetworkService 与虚拟服务账户的区别及合法配置方法。
keywords: Windows服务账户, LocalSystem, NetworkService, 虚拟服务账户, 最小权限
---

在 Windows 上装一个服务，安装程序经常默认让它跑在 LocalSystem 下。能跑，但这是把本机最高权限发给了一个可能只需要读一个文件夹的程序。服务账户选错，是 Windows 服务器上最常见、也最容易改的安全问题。本文只讲合法的系统管理方法。

## 四种账户到底有什么区别

**LocalSystem（SYSTEM）**：本机最高权限，能访问几乎所有文件和注册表，对外访问网络时以计算机账户身份出现。系统核心服务用它没问题，第三方服务用它，等于这个服务一旦被攻破，攻击者直接拿到整台机器。

**LocalService**：权限很低的本地账户，访问网络时以匿名身份出现。适合完全不需要网络身份、只需本地低权限的服务。

**NetworkService**：本地权限同样低，但访问网络时以计算机账户身份出现。适合需要访问共享文件夹、域内资源，但不需要本机高权限的服务。

**虚拟服务账户（Virtual Service Account）**：形如 `NT SERVICE\服务名`，Windows 7/Server 2008 R2 起提供。每个服务一个独立身份，不需要你管理密码，系统自动处理；你可以像给普通用户一样，只给它某个文件夹的读写权限。这是现在新部署服务的首选。

还有一种是**组托管服务账户（gMSA）**，域环境里用，密码由域控自动轮换，适合多台服务器共用同一服务身份的场景。个人电脑和单机服务器用虚拟服务账户就够了。

## 怎么看一个服务现在跑在什么账户下

用管理员身份打开终端，合法命令即可：

```bat
sc.exe qc 服务名
```

输出里的 `SERVICE_START_NAME` 就是登录账户。图形界面也可以：`services.msc` 里看「登录为」一列，或者双击服务看「登录」选项卡。想批量盘点，用 PowerShell：

```powershell
Get-CimInstance Win32_Service |
  Select-Object Name, StartName |
  Where-Object { $_.StartName -eq 'LocalSystem' }
```

先盘点，再动手。很多服务跑 LocalSystem 只是因为安装程序偷懒，并非真的需要。

## 把服务降权到虚拟服务账户

以一个自建服务 `MyApp` 为例，步骤是先给权限、再换账户、最后验证：

1. 给数据目录授权：文件夹属性 → 安全 → 添加 `NT SERVICE\MyApp`，只给「修改」权限，不要给「完全控制」；
2. 在 `services.msc` 里把登录账户改成 `NT SERVICE\MyApp`，密码留空（系统自动管理）；
3. 重启服务，检查日志和功能是否正常；
4. 如果服务需要访问网络共享，确认对方共享权限里有这台计算机的账户（虚拟服务账户在网络上以计算机身份出现）。

如果服务确实需要某个特权（比如监听低端口、写事件日志），优先单独授予对应用户权限（`secpol.msc` → 本地策略 → 用户权限分配），而不是直接升回 LocalSystem。

## 判断标准：一张简单的决策表

- 只需本地低权限、不碰网络：LocalService 或虚拟服务账户；
- 需要访问域内共享/资源：NetworkService、虚拟服务账户或 gMSA；
- 需要精细控制它能碰哪些文件夹：虚拟服务账户；
- 明确需要本机最高权限（驱动相关、系统级工具）：LocalSystem，但要能说出为什么。

原则只有一条：**权限给到刚好能干活为止。** 服务被攻破是概率问题，攻破后能造成多大损失，是你选账户时就决定了的。

## 延伸阅读

- [EXE/DLL 与 TrustedInstaller 权限原理](/exe-dll-trustedinstaller-permissions/)
- [项目安全清单：上线前逐项核对](/project-security-checklist/)
