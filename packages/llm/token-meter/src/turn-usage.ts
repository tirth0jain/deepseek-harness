import { assistantStreamHasVisibleContent, lastAssistantStreamChunk } from '@deepseek-ai/dsh-llm/assistant-stream'
import type { AssistantMessage, TokenUsage } from '@deepseek-ai/dsh-llm/types'
import type {} from '@deepseek-ai/dsh-llm-retry/types'
import type { SessionEvent } from '@deepseek-ai/dsh-session/types'

/** One provider/model route that contributed a billed request attempt. */
export interface TurnTokenUsageRoute {
  readonly provider: string
  readonly model: string
}

/**
 * One billed attempt's own buckets, route, and settle instant.
 *
 * The aggregate below cannot price a Turn whose attempts billed at different
 * rates — a model switched mid-Turn, or a tariff whose peak band opened while
 * the Turn was running — because summed buckets no longer name one rate. These
 * records keep the split the provider actually reported, so every attempt is
 * priced at the route and the moment that served it.
 */
export interface TurnTokenUsageAttempt {
  /** Uncached prompt input for this attempt. */
  readonly uncachedInputTokens: number
  readonly outputTokens: number
  /** Present only when this attempt reported the bucket. */
  readonly cacheReadTokens?: number
  /** Present only when this attempt reported the bucket. */
  readonly cacheWriteTokens?: number
  /** Present only when the attempt carried provider/model attribution. */
  readonly route?: TurnTokenUsageRoute
  /** Epoch ms at which this attempt's usage was recorded. */
  readonly at: number
}

/** Exact provider-reported token accounting for every attempt in one completed Turn. */
export interface TurnTokenUsage {
  /** Sum of uncached prompt input across all attempts. */
  readonly uncachedInputTokens: number
  readonly outputTokens: number
  /** Exact aggregate prompt plus output total across all attempts. */
  readonly totalTokens: number
  /**
   * Present when at least one attempt reported the bucket and every attempt
   * that omitted it reported an exact total with no unexplained prompt tokens;
   * an omitted zero-valued bucket contributes zero to the sum.
   */
  readonly cacheReadTokens?: number
  /**
   * Present when at least one attempt reported the bucket and every attempt
   * that omitted it reported an exact total with no unexplained prompt tokens;
   * an omitted zero-valued bucket contributes zero to the sum.
   */
  readonly cacheWriteTokens?: number
  /** Output subset, present only when every attempt reported it. */
  readonly reasoningTokens?: number
  /** Present only when every billed attempt has provider/model attribution. */
  readonly routes?: readonly TurnTokenUsageRoute[]
  /** Every billed attempt, in log order: what a spend estimate prices. */
  readonly attempts?: readonly TurnTokenUsageAttempt[]
}

interface NormalizedAttempt {
  readonly inputTokens: number
  readonly outputTokens: number
  readonly totalTokens: number
  readonly cacheReadTokens?: number
  readonly cacheWriteTokens?: number
  readonly reasoningTokens?: number
  readonly route?: TurnTokenUsageRoute
  /** Epoch ms of the event that closed this attempt. */
  readonly at: number
}

type AttemptState =
  | { readonly kind: 'idle' }
  | {
    readonly kind: 'open'
    readonly turn: number
    readonly step: number
    readonly sample?: TokenUsage
  }
  | {
    readonly kind: 'finishClosed'
    readonly turn: number
    readonly step: number
  }
  | {
    readonly kind: 'settled'
    readonly turn: number
    readonly step: number
    readonly by: 'message' | 'retry'
  }

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function safeSum(values: readonly number[]): number | undefined {
  let total = 0
  for (const value of values) {
    total += value
    if (!Number.isSafeInteger(total)) return undefined
  }
  return total
}

function messageRoute(message: AssistantMessage): TurnTokenUsageRoute | undefined {
  const { provider, model } = message.source
  return provider.length > 0 && model.length > 0 ? { provider, model } : undefined
}

function streamUsage(stream: SessionEvent<'assistant/message'>['data']['stream']): TokenUsage | undefined {
  return lastAssistantStreamChunk(stream, 'usage')?.usage
}

function normalizeUsage(
  usage: TokenUsage,
  at: number,
  route?: TurnTokenUsageRoute,
): NormalizedAttempt | undefined {
  const {
    inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, reasoningTokens, totalTokens,
  } = usage
  if (!isCount(inputTokens) || !isCount(outputTokens)) return undefined
  if (cacheReadTokens !== undefined && !isCount(cacheReadTokens)) return undefined
  if (cacheWriteTokens !== undefined && !isCount(cacheWriteTokens)) return undefined
  if (reasoningTokens !== undefined && (!isCount(reasoningTokens) || reasoningTokens > outputTokens)) {
    return undefined
  }

  const knownPrompt = safeSum([
    inputTokens,
    ...cacheReadTokens === undefined ? [] : [cacheReadTokens],
    ...cacheWriteTokens === undefined ? [] : [cacheWriteTokens],
  ])
  if (knownPrompt === undefined) return undefined

  let exactTotal: number
  if (totalTokens !== undefined) {
    if (!isCount(totalTokens)) return undefined
    const exactPrompt = totalTokens - outputTokens
    if (!isCount(exactPrompt) || exactPrompt < knownPrompt) return undefined
    if (cacheReadTokens !== undefined && cacheWriteTokens !== undefined && exactPrompt !== knownPrompt) {
      return undefined
    }
    exactTotal = totalTokens
  } else {
    // Adapters omit zero-valued cache buckets: once a provider reports either
    // cache bucket it reported prompt cache composition, so the absent other
    // bucket contributes zero. Without any cache bucket or an exact total, the
    // prompt may hold unreported cache and the derived total is not exact.
    if (cacheReadTokens === undefined && cacheWriteTokens === undefined) return undefined
    const derivedTotal = safeSum([knownPrompt, outputTokens])
    if (derivedTotal === undefined) return undefined
    exactTotal = derivedTotal
  }

  return {
    inputTokens,
    outputTokens,
    totalTokens: exactTotal,
    at,
    ...cacheReadTokens === undefined ? {} : { cacheReadTokens },
    ...cacheWriteTokens === undefined ? {} : { cacheWriteTokens },
    ...reasoningTokens === undefined ? {} : { reasoningTokens },
    ...route === undefined ? {} : { route },
  }
}

/**
 * Aggregate one optional cache bucket across a Turn's attempts.
 *
 * A provider that reports either cache bucket omits zero-valued buckets from
 * individual attempts, so an omitted bucket contributes zero once that
 * attempt's exact prompt total is fully explained by its input, output, and
 * reported buckets. If any omission leaves prompt tokens unexplained, the
 * missing composition may be nonzero and the aggregate stays absent rather
 * than understating it. The bucket stays absent when no attempt reports it.
 * @param attempts - Normalized attempts in log order.
 * @param bucket - Cache bucket to aggregate.
 * @returns The exact sum, or undefined when no attempt reports it or an omission is unexplained.
 */
function aggregateCacheBucket(
  attempts: readonly NormalizedAttempt[],
  bucket: 'cacheReadTokens' | 'cacheWriteTokens',
): number | undefined {
  if (!attempts.some(attempt => attempt[bucket] !== undefined)) return undefined
  let total = 0
  for (const attempt of attempts) {
    const hiddenPrompt = attempt.totalTokens - attempt.outputTokens - attempt.inputTokens
      - (attempt.cacheReadTokens ?? 0) - (attempt.cacheWriteTokens ?? 0)
    if (attempt[bucket] === undefined && hiddenPrompt > 0) return undefined
    total += attempt[bucket] ?? 0
    if (!Number.isSafeInteger(total)) return undefined
  }
  return total
}

function aggregateAttempts(attempts: readonly NormalizedAttempt[]): TurnTokenUsage | undefined {
  if (attempts.length === 0) return undefined
  const inputTokens = safeSum(attempts.map(attempt => attempt.inputTokens))
  const outputTokens = safeSum(attempts.map(attempt => attempt.outputTokens))
  const totalTokens = safeSum(attempts.map(attempt => attempt.totalTokens))
  if (inputTokens === undefined || outputTokens === undefined || totalTokens === undefined) return undefined

  const reasoning = attempts.map(attempt => attempt.reasoningTokens)
  const cacheReadTokens = aggregateCacheBucket(attempts, 'cacheReadTokens')
  const cacheWriteTokens = aggregateCacheBucket(attempts, 'cacheWriteTokens')
  const reasoningTokens = reasoning.every(isCount) ? safeSum(reasoning) : undefined
  // Reasoning is bounded by output. Safe required aggregates therefore imply a
  // safe optional reasoning sum.

  let routes: readonly TurnTokenUsageRoute[] | undefined
  const attributed = attempts.map(attempt => attempt.route)
  if (attributed.every((route): route is TurnTokenUsageRoute => route !== undefined)) {
    const unique = new Map<string, TurnTokenUsageRoute>()
    for (const route of attributed) unique.set(`${route.provider}\0${route.model}`, route)
    routes = [...unique.values()]
  }

  return {
    uncachedInputTokens: inputTokens,
    outputTokens,
    totalTokens,
    ...cacheReadTokens === undefined ? {} : { cacheReadTokens },
    ...cacheWriteTokens === undefined ? {} : { cacheWriteTokens },
    ...reasoningTokens === undefined ? {} : { reasoningTokens },
    ...routes === undefined ? {} : { routes },
    attempts: attempts.map(attempt => ({
      uncachedInputTokens: attempt.inputTokens,
      outputTokens: attempt.outputTokens,
      at: attempt.at,
      ...attempt.cacheReadTokens === undefined ? {} : { cacheReadTokens: attempt.cacheReadTokens },
      ...attempt.cacheWriteTokens === undefined ? {} : { cacheWriteTokens: attempt.cacheWriteTokens },
      ...attempt.route === undefined ? {} : { route: attempt.route },
    })),
  }
}

function sameAttempt(
  state: Exclude<AttemptState, { kind: 'idle' }>,
  turn: number,
  step: number,
): boolean {
  return state.turn === turn && state.step === step
}

/**
 * Whether one terminal attempt ended without content or provider usage.
 *
 * A request that failed before the model delivered anything — an empty stream,
 * a stream whose only chunks are failure finishes, or empty block boundaries
 * around one — has no accounting to contribute. Such an attempt must not hide
 * an otherwise exact Turn; an attempt that delivered content or a tool call
 * without usage still fails closed.
 * @param stream - the attempt's durable compact stream.
 * @returns true only for an empty stream or one with failure finishes and no visible content.
 */
function isUnbilledFailure(stream: SessionEvent<'assistant/attempt'>['data']['stream']): boolean {
  if (stream.length === 0) return true
  if (assistantStreamHasVisibleContent(stream)) return false
  let failed = false
  for (const record of stream) {
    if (record.type !== 'chunk') return false
    switch (record.chunk.type) {
      case 'finish':
        if (record.chunk.reason.kind !== 'error' && record.chunk.reason.kind !== 'aborted') return false
        failed = true
        break
      case 'block-start':
        break
      case 'block-end':
        if (record.chunk.block.type === 'tool-call') return false
        break
      case 'tool-call-delta':
        return false
      default:
        return false
    }
  }
  return failed
}

/**
 * Fold one complete Turn's durable attempt lifecycle into exact token accounting.
 *
 * No attempt is inferred from a usage sample. Any missing lifecycle boundary,
 * incomplete attempt usage, unsafe count, or contradictory exact total makes
 * the whole disclosure unavailable; a content-free failed attempt that closed
 * without usage contributes nothing instead.
 * @param events - Turn-local durable events from `turn/start` through `turn/end`.
 * @returns exact aggregate usage, or undefined when it cannot be proven.
 */
export function deriveTurnTokenUsage(events: readonly SessionEvent[]): TurnTokenUsage | undefined {
  let state: AttemptState = { kind: 'idle' }
  const attempts: NormalizedAttempt[] = []
  let turn: number | undefined
  let sawEnd = false
  let invalid = false

  // `at` is the closing event's own time: the moment the provider's accounting
  // for this attempt became durable, which is what places it on a rate
  // schedule's clock. An attempt closed by a retry or a step end is stamped
  // with that boundary instead, because it has no completion of its own.
  const closeOpen = (at: number, route?: TurnTokenUsageRoute): boolean => {
    if (state.kind !== 'open' || state.sample === undefined) return false
    const normalized = normalizeUsage(state.sample, at, route)
    if (normalized === undefined) return false
    attempts.push(normalized)
    return true
  }

  for (const event of events) {
    if (invalid) break
    if (event.type === 'turn/start') {
      if (turn !== undefined || state.kind !== 'idle') invalid = true
      else turn = event.data.turn
      continue
    }
    if (turn === undefined) {
      invalid = true
      break
    }
    if (event.type === 'turn/end') {
      if (event.data.turn !== turn || state.kind !== 'idle' || sawEnd) invalid = true
      else sawEnd = true
      continue
    }
    if (sawEnd) {
      invalid = true
      break
    }
    if (event.type === 'step/start') {
      if (event.data.turn !== turn || state.kind !== 'idle') invalid = true
      else state = { kind: 'open', turn, step: event.data.step }
      continue
    }
    if (event.type === 'llm/retry-started') {
      if (event.data.turn !== turn
        || state.kind !== 'settled'
        || state.by !== 'retry'
        || !sameAttempt(state, event.data.turn, event.data.step)) invalid = true
      else state = { kind: 'open', turn, step: event.data.step }
      continue
    }
    // A finished attempt without a retry record is followed by the step's next attempt.
    if (state.kind === 'finishClosed' && (event.type === 'assistant/attempt' || event.type === 'assistant/message')) {
      state = { kind: 'open', turn: state.turn, step: state.step }
    }
    if (event.type === 'assistant/attempt') {
      if (event.data.turn !== turn
        || state.kind !== 'open'
        || !sameAttempt(state, event.data.turn, event.data.step)) {
        invalid = true
        continue
      }
      const sample: TokenUsage | undefined = streamUsage(event.data.stream) ?? state.sample
      if (sample === undefined && isUnbilledFailure(event.data.stream)) {
        state = { kind: 'finishClosed', turn, step: event.data.step }
        continue
      }
      state = { kind: 'open', turn, step: event.data.step, ...(sample === undefined ? {} : { sample }) }
      if (!closeOpen(event.time)) invalid = true
      else state = { kind: 'finishClosed', turn, step: event.data.step }
      continue
    }
    if (event.type === 'assistant/message') {
      if (event.data.turn !== turn
        || state.kind !== 'open'
        || !sameAttempt(state, event.data.turn, event.data.step)) {
        invalid = true
        continue
      }
      const sample = event.data.usage ?? streamUsage(event.data.stream)
      if (sample !== undefined) state = { ...state, sample }
      if (!closeOpen(event.time, messageRoute(event.data.message))) invalid = true
      else state = { kind: 'settled', turn, step: event.data.step, by: 'message' }
      continue
    }
    if (event.type === 'llm/retry') {
      if (event.data.turn !== turn || state.kind === 'idle'
        || !sameAttempt(state, event.data.turn, event.data.step)) {
        invalid = true
        continue
      }
      if (state.kind === 'settled' || (state.kind === 'open' && !closeOpen(event.time))) invalid = true
      if (!invalid) state = { kind: 'settled', turn, step: event.data.step, by: 'retry' }
      continue
    }
    if (event.type === 'step/end') {
      if (event.data.turn !== turn || state.kind === 'idle'
        || !sameAttempt(state, event.data.turn, event.data.step)) {
        invalid = true
        continue
      }
      if (state.kind === 'open' && !closeOpen(event.time)) invalid = true
      if (!invalid) state = { kind: 'idle' }
    }
  }

  return invalid || !sawEnd || state.kind !== 'idle' ? undefined : aggregateAttempts(attempts)
}
