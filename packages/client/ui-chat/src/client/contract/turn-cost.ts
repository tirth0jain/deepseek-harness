/** Published-rate lookup contract shared by the Chat viewport and its Slot declarations. */

import type { UsageRateSchedule } from '@deepseek-ai/dsh-token-meter/client'

/** Resolve one exact route's published rate and peak band, or undefined when the route is unpriced. */
export type TurnRateLookup = (provider: string, model: string) => UsageRateSchedule | undefined
