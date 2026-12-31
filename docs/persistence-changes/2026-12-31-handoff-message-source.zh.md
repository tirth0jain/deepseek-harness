---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-31-handoff-message-source

[English](2026-12-31-handoff-message-source.md) | 中文

## 概述

为 Session 格式加入 `handoff` 消息来源类型。续接会话以 `{ kind: 'handoff', summary }` 写入开场消息；该变体现已进入 user、developer 与 spliced inbox 消息来源联合类型，并因此进入 `session/title-llm-request` 消息联合类型。消息 id、角色、内容与事件信封均未变化，因此这是同版本的新增。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-12-31-handoff-message-source
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-12-16-browser-screenshot-css-viewport"
    after: "c4daedbb844bcad790e067ade2a855b235285e46acd91ef29cc95da6d956c1a7"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-12-16-browser-screenshot-css-viewport"
    after: "590199bd4bfb2a24f6a32d6e9c5c686d350132688f805aa7bb4a65f0e4481558"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-12-16-browser-screenshot-css-viewport"
    after: "2384161b5a98f196778ba1efec064c2270f5a8851a9c57fddaa68c03204a5db2"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-12-16-browser-screenshot-css-viewport"
    after: "d2300f5138bb93efe1db05721d376c6f2df12d01d0022b3b651c7b2eb3d42d23"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

早于 handoff 类型的旧读者会把该来源当作未知消息来源：消息来源契约要求消费者对未知类型走默认分支，因此它们保留消息与不透明的 `source` 对象（包括 `summary`），并正常读取角色和内容。不支持 handoff 的转录界面会将携带的内容显示为普通用户消息，而不是一行续接提示；该类型唯一新增的行为是本 fork 的列表折叠在续接消息带 handoff 类型时清除 `blank`，没有该规则的读者保持 handoff 之前的空白行为，消息在产生回合后仍会出现。旧读者也会接受标题请求消息联合类型中的新分支，因为该请求日志保存普通消息值，其标题提示由记录文本构成。新读者保持所有既有 user、model、tool、system-prompt 与生产者自有来源不变，并接受没有 handoff 来源的历史记录。无需提升头部版本：联合类型只会放宽，每条已存消息保持原有含义。

<a id="verification"></a>
## 验证

与 handoff、Session 列表、会话范围、ui-workspace 续接提示、ui-chat 流式与滚动、JSONL 持久化、认证、命令、压缩、目录发现、目标与调度相关的聚焦套件全部通过：21 个文件、701 个测试。`pnpm run build --serial` 通过全部十项构建门禁（含 host 与 client 编译器）；`pnpm run verify-persistence-changes`、`pnpm run verify-persistence-catalog` 和 `pnpm run verify-persistence-formats` 在记录后的代码树上通过。

<a id="dev-note"></a>
## 开发备注

无。
