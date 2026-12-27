# Agent Note: Exact Turn usage across unbilled failures and late replacements

Status: implemented

English | [中文](2026-12-25-turn-usage-billing-evidence.zh.md)

## Problem

Web Chat hides a completed Turn's expandable usage row when `deriveTurnTokenUsage` cannot prove exact accounting. The [original per-Turn usage decision](../../archived/feature/2026-08-24-web-per-turn-token-usage.md) made the fold strict: every started attempt must close with usage, and the Turn window ends at `turn/end`. Real Session logs showed four forms of evidence the strict fold misread:

- Retried transport failures produce a content-free `assistant/attempt` stream with a terminal failure finish and no usage. The failed request billed nothing, but its presence hid the successful attempts' exact usage.
- Compaction's tool-result pruner appends replacement `tool/result` events after `turn/end` while retaining the replaced event's turn tag. Those surface rewrites are not Turn accounting or lifecycle, yet the fold accepted all matching events and rejected the events after the end.
- Historical Messages-protocol records omit `totalTokens` and a zero-valued `cacheWriteTokens` while reporting exact disjoint input, output, and cache-read counts. The fold refused to derive a total unless both optional cache buckets were present.
- Vercel's Anthropic-protocol usage omits a zero-valued `cacheReadTokens` on a cold first attempt while later attempts in the same Turn report it. The exact total proves the omission is zero, yet requiring every attempt to report the bucket hid the Turn's cached input and cache-hit display.

## Decision

**The fold ignores attempts proven to have billed nothing, derives an exact total from reported cache buckets, and receives only the Turn window from Chat.** Each rule stays narrow; evidence of a billed call without usage still hides the disclosure.

- `deriveTurnTokenUsage` treats an `assistant/attempt` as unbilled only when its stream is empty or contains no visible content and no tool call, its only contributing chunk is an `error` or `aborted` finish, and neither stream nor caller state carries a usage sample. The attempt closes without a usage record. Any text, reasoning, or tool-call output, including packed stream runs, without usage still makes the fold return no result.
- When `totalTokens` is absent, a derived exact total requires at least one reported cache bucket. The other bucket is omitted only when its adapter omits zero-valued buckets, so it contributes zero. With neither cache bucket nor an exact total, the prompt's cache composition is unknown and the fold still fails closed.
- `aggregateAttempts` carries a cache bucket when at least one attempt reports it and every attempt omitting it has an exact total with no unexplained prompt tokens. An omitted zero-valued bucket contributes zero to the sum; an omission that leaves prompt tokens unexplained keeps that bucket absent. Reasoning and route aggregates remain strict.
- Web Chat's turn-tail node passes only the session events at or before the matched `turn/end` to the fold. The fold's own lifecycle contract remains strict: a caller that supplies events after `turn/end` still gets no result.

The per-attempt records, strict reasoning and route omission, and whole-log `tokenUsage` projection remain unchanged. The composer statistics continue to read the projection, and no durable format or UI presentation changes.

## Alternatives considered

**Skip every attempt without usage.** A failed transport attempt is common, but an attempt that delivered text, reasoning, or a tool call and lacked usage may have been billed and only reported incompletely. Skipping it would present an underestimate as an exact Turn total.

**Relax the fold to accept surface events after `turn/end`.** Replacement events retain the replaced item's turn tag, but allowing any event after the end would also accept a late accounting or lifecycle record and could double-count a later Turn. Limiting the caller's window keeps the accounting fold's strict ordering contract testable on its own.

**Always derive a total from input, output, and whichever cache buckets exist.** Without an exact provider total or any cache reporting, an omitted cache bucket could be nonzero and the derived total would undercount the prompt. Requiring at least one reported cache bucket limits the zero assumption to adapters whose omission states it.

**Change the adapter or provider plugin to always emit `totalTokens` and `cacheWriteTokens`.** That fixes only records written after the change. Existing Session logs already carry exact disjoint counts whose zero bucket was omitted, and the fold is the durable-evidence consumer for those logs.

## Consequences

Completed Turns with successful usage now show their exact per-Turn row across content-free transport retries, tool-result replacements appended after `turn/end`, historical usage records missing only a zero-valued cache-write bucket, and Turns whose cold attempts omit a zero-valued cache-read bucket. The cache-read aggregate and cache-hit percentage now appear for those Turns; an omission the exact total leaves unexplained still hides the aggregate. Content-producing failed attempts without usage, Turns with aborted or interrupted incomplete attempts, and records with no cache buckets and no exact total remain hidden.

The derived-total assumption is limited to adapters that omit zero-valued cache buckets. A provider that reports one cache bucket but genuinely does not know the other would be underestimated; such a provider must report an exact `totalTokens` or all cache buckets rather than omit one.

Focused token-meter tests pin the unbilled-failure rule, content and tool-call fail-closed cases, cache-bucket omission and proven-zero aggregation, and lifecycle validation. Assembled Web Chat tests pin Turn usage publication across a late replacement and a content-free failed retry attempt.
