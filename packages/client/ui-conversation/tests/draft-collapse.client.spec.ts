// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { collapsedDraftHeight, draftOverflowsCollapsedHeight } from '../src/client/skeleton/draft-collapse.ts'

afterEach(() => { document.body.replaceChildren() })

/**
 * Build the scrollport and editable surface the helpers measure.
 * @param options - inline line metrics and the scrollport's reported content height.
 * @returns the two elements, attached to the document for computed styles.
 */
function fixture(options: { lineHeight?: string; paddingTop?: string; scrollHeight?: number } = {}) {
  const scroll = document.createElement('div')
  scroll.setAttribute('data-input-scroll', '')
  const input = document.createElement('div')
  input.setAttribute('data-composer-input', '')
  input.style.lineHeight = options.lineHeight ?? '24px'
  input.style.paddingTop = options.paddingTop ?? '4px'
  scroll.append(input)
  Object.defineProperty(scroll, 'scrollHeight', { value: options.scrollHeight ?? 400, configurable: true })
  document.body.append(scroll)
  return { scroll, input }
}

describe('composer draft collapse geometry', () => {
  it('sizes the collapsed box to four line-heights plus the surface top padding', () => {
    const { input } = fixture({ lineHeight: '24px', paddingTop: '4px' })
    expect(collapsedDraftHeight(input)).toBe(100)
    input.style.lineHeight = '28px'
    input.style.paddingTop = '6px'
    expect(collapsedDraftHeight(input)).toBe(118)
  })

  it('falls back to the default line height when no font preference has resolved', () => {
    const { input } = fixture({ lineHeight: 'normal', paddingTop: '4px' })
    expect(collapsedDraftHeight(input)).toBe(100)
    input.style.paddingTop = ''
    expect(collapsedDraftHeight(input)).toBe(96)
  })

  it('reports overflow only when the draft exceeds the collapsed box', () => {
    expect(draftOverflowsCollapsedHeight(fixture({ scrollHeight: 100 }).scroll)).toBe(false)
    expect(draftOverflowsCollapsedHeight(fixture({ scrollHeight: 101 }).scroll)).toBe(true)
    expect(draftOverflowsCollapsedHeight(fixture({ scrollHeight: 400 }).scroll)).toBe(true)
  })
})
