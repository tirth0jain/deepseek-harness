/** Collapse geometry for the composer's draft scrollport. */

/** The draft lines a collapsed composer keeps visible. */
export const COLLAPSED_DRAFT_LINES = 4

/** Line height assumed before the composer's font-size preference resolves. */
const FALLBACK_LINE_HEIGHT_PX = 24

/**
 * Height of the collapsed draft box: the visible lines plus the top padding
 * the editable surface adds above its first line. Mirrors the
 * `.scroll[data-collapsed]` max-height in InputBar.module.css.
 * @param input - the composer's contenteditable surface.
 * @returns the collapsed height in CSS pixels.
 */
export function collapsedDraftHeight(input: HTMLElement): number {
  const style = getComputedStyle(input)
  const lineHeight = Number.parseFloat(style.lineHeight)
  const paddingTop = Number.parseFloat(style.paddingTop)
  return COLLAPSED_DRAFT_LINES * (Number.isFinite(lineHeight) ? lineHeight : FALLBACK_LINE_HEIGHT_PX)
    + (Number.isFinite(paddingTop) ? paddingTop : 0)
}

/**
 * Whether the draft is taller than the collapsed box. The scrollport keeps
 * reporting its full content height under the collapsed max-height, so the
 * same probe answers both collapsed and expanded states.
 * @param scrollport - the composer's `[data-input-scroll]` element.
 * @returns true when collapsing would clip the draft.
 */
export function draftOverflowsCollapsedHeight(scrollport: HTMLElement): boolean {
  const input = scrollport.querySelector<HTMLElement>('[data-composer-input]') ?? scrollport
  return scrollport.scrollHeight > collapsedDraftHeight(input) + 0.5
}
