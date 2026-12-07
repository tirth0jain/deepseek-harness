/** Session-list metadata projection definition registered by `SessionQueryEngine`. */

import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { ProjectionDefinition } from '@deepseek-ai/dsh-session-projection'
// Type-only: merges the agent/inbox/spliced member into SessionEventMap, which
// is what a handoff continuation's opening history is logged as.
import type {} from '@deepseek-ai/dsh-agent'
import { z } from 'zod'
import type { SessionListMetadata } from './types.ts'

const sessionListMetadataSchema: z.ZodType<SessionListMetadata> = z.object({
  blank: z.boolean(),
  lastPromptAt: z.number().nullable(),
})

/**
 * Whether one committed event injects the history a handoff continuation
 * carried in.
 *
 * A handoff queues its recap on the Agent rather than appending it to the
 * surface, because the Agent loop writes the system prompt at the first step
 * and only the batch-leading position is migratable. The Session therefore
 * holds a conversation without having run a turn, and the `blank` bit — whose
 * whole purpose is to keep an unused New Session row hidden and reusable —
 * must not describe it: a continuation is neither empty nor reusable, and
 * calling it blank hides the Session a handoff just created, since it is not
 * the selected one and search excludes blank rows.
 * @param event - next committed Session event.
 * @returns whether the event carries a continued conversation's opening history.
 */
function carriedConversation(event: SessionEvent): boolean {
  return event.type === 'agent/inbox/spliced'
    && event.data.inserted.some(message => message.source.kind === 'handoff')
}

/** Advance blankness and human-prompt recency without retaining history. */
function applySessionListMetadata(
  state: SessionListMetadata,
  event: SessionEvent,
): SessionListMetadata {
  const blank = state.blank && event.type !== 'turn/start' && !carriedConversation(event)
  const lastPromptAt = event.type === 'user/message' && event.data.source.kind === 'user'
    ? event.time
    : state.lastPromptAt
  return blank === state.blank && lastPromptAt === state.lastPromptAt
    ? state
    : { blank, lastPromptAt }
}

/**
 * Blankness and latest human-prompt time folded per Session; persisted at state
 * version 2: a continued Session's injected history clears `blank` without a
 * turn, so a row folded by v1 holds a bit this version must recompute, not
 * reuse.
 */
export const sessionListMetadataDefinition = {
  key: 'sessionListMetadata',
  stateSchema: sessionListMetadataSchema,
  init: () => ({ blank: true, lastPromptAt: null }),
  apply: applySessionListMetadata,
  wire: { viewSchema: sessionListMetadataSchema, view: state => state },
  stateVersion: 2,
} satisfies ProjectionDefinition<'sessionListMetadata', SessionListMetadata>
