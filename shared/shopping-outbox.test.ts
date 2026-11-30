import { describe, expect, it } from 'vitest'
import * as v from 'valibot'
import { classifyWrite, pendingChangeCount, shoppingOutboxSchema, syncSummary, type ShoppingOp } from './shopping-outbox'

const insert: ShoppingOp = {
  type: 'insert',
  listId: 'list',
  householdId: 'home',
  items: [
    {
      id: 'a',
      sectionId: null,
      name: 'Milk',
      position: 1,
    },
    {
      id: 'b',
      sectionId: 'dairy',
      name: 'Eggs',
      position: 2,
    },
  ],
}
const rename: ShoppingOp = {
  type: 'rename',
  id: 'a',
  name: 'Oat milk',
}
const move: ShoppingOp = {
  type: 'position',
  id: 'a',
  position: 3,
  sectionId: 'dairy',
}
const remove: ShoppingOp = {
  type: 'delete',
  id: 'a',
}

describe('classifyWrite', () => {
  it('keeps any change for later when the network is unreachable', () => {
    for (const op of [insert, rename, move, remove]) {
      expect(classifyWrite(op, {
        status: 0,
        error: { code: '' },
      })).toBe('network')
    }
  })

  it('treats a repeated insert (same ids already saved) as done', () => {
    expect(classifyWrite(insert, {
      status: 409,
      error: { code: '23505' },
    })).toBe('done')
  })

  it('skips a rename or move of an item that is gone (delete wins)', () => {
    expect(classifyWrite(rename, {
      status: 200,
      error: null,
      rowCount: 0,
    })).toBe('skipped')
    expect(classifyWrite(move, {
      status: 200,
      error: null,
      rowCount: 0,
    })).toBe('skipped')
  })

  it('counts deleting an item that is already gone as done', () => {
    expect(classifyWrite(remove, {
      status: 204,
      error: null,
    })).toBe('done')
  })

  it('reports other server errors as failed', () => {
    expect(classifyWrite(rename, {
      status: 403,
      error: { code: '42501' },
    })).toBe('failed')
    expect(classifyWrite(remove, {
      status: 500,
      error: { code: 'XX000' },
    })).toBe('failed')
  })

  it('is done when the write matched its row', () => {
    expect(classifyWrite(rename, {
      status: 200,
      error: null,
      rowCount: 1,
    })).toBe('done')
  })
})

describe('syncSummary', () => {
  it('says nothing when nothing was sent', () => {
    expect(syncSummary(0, 0, 0)).toBeNull()
  })

  it('counts synced, skipped and failed changes', () => {
    expect(syncSummary(1, 0, 0)).toBe('Synced 1 offline change.')
    expect(syncSummary(4, 1, 0)).toBe('Synced 4 offline changes · 1 skipped (already removed from the list).')
    expect(syncSummary(2, 0, 1)).toBe('Synced 2 offline changes · 1 could not be saved.')
    expect(syncSummary(0, 2, 0)).toBe('Offline changes: 2 skipped (already removed from the list).')
  })
})

describe('outbox storage', () => {
  it('round-trips through JSON and rejects malformed entries', () => {
    const ops = [insert, rename, move, remove]
    expect(v.parse(shoppingOutboxSchema, JSON.parse(JSON.stringify(ops)))).toEqual(ops)
    expect(v.safeParse(shoppingOutboxSchema, [{
      type: 'rename',
      id: 'a',
    }]).success).toBe(false)
  })

  it('counts changes per item', () => {
    expect(pendingChangeCount([insert, rename, remove])).toBe(4)
  })
})
