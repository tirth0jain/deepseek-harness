---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-31-handoff-message-source

English | [中文](2026-12-31-handoff-message-source.zh.md)

## Summary

Adds the `handoff` message source kind to the Session format. A continued Session writes its opening message with `{ kind: 'handoff', summary }`; that variant now appears in the user, developer, and spliced inbox message-source unions and, through them, in the `session/title-llm-request` message union. The message id, role, content, and event envelope are unchanged, so this is a same-version addition.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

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
## Compatibility

Older readers that predate the handoff kind treat the source as an unknown message source: the message-source contract tells consumers to fall through unknown kinds, so they keep the message and its opaque `source` object (including `summary`) and read the role and content normally. A transcript without handoff support renders the carried content as an ordinary user message rather than a one-line continuation notice; the only behavior the new kind adds is the fork's list fold that clears `blank` for a continuation whose opening message carries the handoff kind, and a reader without it simply retains the pre-handoff blank behavior, so the messages remain visible once a turn runs. Older readers also accept the new alternative in the title-request message union because that request log stores ordinary message values and its title prompt is built from the recorded text. New readers keep every existing user, model, tool, system-prompt, and producer-owned source unchanged and accept historical records with no handoff source. No header version change is required: the union only widened, and every stored message keeps its prior meaning.

<a id="verification"></a>
## Verification

The focused suites for the handoff, Session list, session scope, ui-workspace handoff notice, ui-chat flow and scroll, JSONL persistence, authentication, commands, compaction, catalog discovery, goal, and schedule passed: 21 files, 701 tests. `pnpm run build --serial` passed all ten build gates, including the host and client compilers, and `pnpm run verify-persistence-changes`, `pnpm run verify-persistence-catalog`, and `pnpm run verify-persistence-formats` pass on the recorded tree.

<a id="dev-note"></a>
## Dev Note

None.
