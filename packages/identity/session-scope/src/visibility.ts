/**
 * Per-call visibility helpers built on the loaded session-scope service.
 *
 * These are the enforcement helpers other packages call inside Remote methods
 * and exact Fetch routes. They live outside the plugin entry so the Loader
 * entry exports only its plugin surface; consumers import this module's
 * declared subpath.
 * @module @deepseek-ai/dsh-session-scope/visibility
 */

import type { Context } from '@deepseek-ai/cordis'
import { RemoteError, type PeerScope } from '@deepseek-ai/dsh-typert-protocol'
import type { SessionScopeService } from './index.ts'
import { scopeMayAccess } from './policy.ts'

/**
 * Answers whether one `cwd` is visible to the caller a predicate was built for.
 *
 * A session with no `cwd` is not visible to a constrained caller. Every web
 * session carries one — a workspace path, or the server's own directory — so
 * the only sessions this hides are ones belonging to no workspace at all,
 * which a scoped deployment has no reason to show.
 */
export type PathVisibility = (path: string | undefined) => boolean

/** The loaded scoping service, if this deployment installed one. */
function scopeService(ctx: Context): SessionScopeService | undefined {
  return ctx.get('sessionScope')
}

/**
 * Build the path-visibility predicate for the Remote call running on `ctx`.
 *
 * Returns a predicate rather than the scope itself, so code that enumerates
 * sessions applies a caller's visibility without knowing how ownership is
 * configured. Must be called from inside a Remote method: `ctx.invocation` is
 * what carries the caller's Peer, and it reads undefined anywhere else.
 *
 * Undefined means unconstrained, which is not the same as a predicate that
 * answers true everywhere. Callers that suppress whole categories of data for
 * a scoped user — the registry-global archive and pin sets, for instance —
 * need to tell those apart.
 * @param ctx - the per-call plugin context inside a Remote method.
 * @returns predicate answering whether one `cwd` is visible to this caller, or
 *   undefined when this deployment does not constrain them.
 */
export function callVisibility(ctx: Context): PathVisibility | undefined {
  return peerVisibility(ctx, ctx.invocation?.peer)
}

/**
 * Build the path-visibility predicate for one Peer.
 *
 * The counterpart to {@link callVisibility} for entry points that are not
 * Remote calls — an exact Fetch route has no `invocation`, so it takes its Peer
 * from the carrier instead.
 * @param ctx - plugin context carrying the scoping service, if loaded.
 * @param peer - the Peer the request was admitted as.
 * @returns predicate answering whether one `cwd` is visible, or undefined when
 *   this deployment does not constrain that caller.
 */
export function peerVisibility(ctx: Context, peer: PeerScope | undefined): PathVisibility | undefined {
  const scope = scopeService(ctx)?.scopeOfPeer(peer)
  if (scope === undefined || scope.admin) return undefined
  return path => path !== undefined && scopeMayAccess(scope, path)
}

/**
 * Read the directory roots the caller of a Remote method owns.
 *
 * {@link callVisibility} answers yes/no about one path, which is all an
 * enumerator needs. An entry point that has to *choose* a path for a caller —
 * a picker deciding where to open — needs the roots themselves.
 * @param ctx - the per-call plugin context inside a Remote method.
 * @returns the caller's absolute roots, or undefined when this deployment does
 *   not constrain them.
 */
export function callRoots(ctx: Context): readonly string[] | undefined {
  return scopeService(ctx)?.rootsOfPeer(ctx.invocation?.peer)
}

/** Wire details for a refusal to reach something outside the caller's own directories. */
export interface SessionScopeRefusalDetails {
  /** What was being reached, named for the operator reading the failure. */
  readonly target: string
  /** Absolute path that was refused, or undefined when the request named none. */
  readonly path: string | undefined
}

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap {
    'session-scope/forbidden': SessionScopeRefusalDetails
  }
}

/**
 * Refuse a path the caller does not own.
 *
 * Every id-addressed entry point funnels through this rather than through a
 * list filter, because a Session the caller cannot see in the sidebar is still
 * reachable by identity: `session.page`, `session.fork` and `session.export`
 * each take a raw Session id.
 * @param maySee - the caller's visibility, or undefined when unconstrained.
 * @param path - absolute path the operation would touch.
 * @param target - human-readable description of what was being reached.
 * @throws RemoteError when the caller is constrained and the path is not theirs.
 */
export function assertVisibility(
  maySee: PathVisibility | undefined,
  path: string | undefined,
  target: string,
): void {
  if (maySee === undefined || maySee(path)) return
  throw new RemoteError(
    'session-scope/forbidden',
    `${target} lies outside the directories this account owns`,
    { target, path },
  )
}
