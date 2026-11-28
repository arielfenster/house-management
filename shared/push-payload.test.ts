import { describe, expect, it } from 'vitest'
import { parsePushPayload, safeNotificationPath } from './push-payload'

describe('push payload', () => {
  it('keeps same-origin paths only', () => {
    expect(safeNotificationPath('/tasks?task=1')).toBe('/tasks?task=1')
    expect(safeNotificationPath('//evil.example.com')).toBe('/')
    expect(safeNotificationPath('https://evil.example.com')).toBe('/')
    expect(safeNotificationPath(undefined)).toBe('/')
  })

  it('parses a payload and rejects anything else', () => {
    expect(parsePushPayload({ title: 'Clean AC filters', body: 'Due tomorrow', url: '/tasks?task=1', tag: 't' })).toEqual({
      title: 'Clean AC filters',
      body: 'Due tomorrow',
      url: '/tasks?task=1',
      tag: 't',
    })
    expect(parsePushPayload({ title: 'x', body: 'y', url: 'javascript:alert(1)' })?.url).toBe('/')
    expect(parsePushPayload({ title: 1 })).toBeNull()
    expect(parsePushPayload('text')).toBeNull()
  })
})
