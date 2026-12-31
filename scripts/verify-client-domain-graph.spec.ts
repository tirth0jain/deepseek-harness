import { describe, expect, it } from 'vitest'
import { isSharedClientDir, resolveClientImport } from './verify-client-domain-graph.ts'

describe('client domain import resolution', () => {
  it('preserves imports that leave src/client from a top-level file', () => {
    expect(resolveClientImport('styles.ts', '../styles/base.css?inline'))
      .toBe('../styles/base.css?inline')
  })

  it('normalizes imports between domains inside src/client', () => {
    expect(resolveClientImport('input/hub.ts', '../queue/store.ts'))
      .toBe('queue/store.ts')
  })

  it('treats the contract layer and the required asset directory as shared layers', () => {
    expect(isSharedClientDir('contract')).toBe(true)
    expect(isSharedClientDir('assets')).toBe(true)
    expect(isSharedClientDir('chat')).toBe(false)
  })
})
