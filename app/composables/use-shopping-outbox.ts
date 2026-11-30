import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '~~/types/database.types'
import {
  classifyWrite,
  isMissingSection,
  pendingChangeCount,
  shoppingOutboxSchema,
  syncSummary,
  type OpOutcome,
  type ShoppingOp,
} from '#shared/shopping-outbox'

/** Runs one shopping item change (PWA-007, D37; rules in shared/shopping-outbox.ts). */
async function runShoppingOp(supabase: SupabaseClient<Database>, op: ShoppingOp): Promise<OpOutcome> {
  switch (op.type) {
    case 'insert': {
      const rows = (sectionless: boolean) => op.items.map(item => ({
        id: item.id,
        list_id: op.listId,
        household_id: op.householdId,
        section_id: sectionless ? null : item.sectionId,
        name: item.name,
        position: item.position,
      }))
      let result = await supabase.from('shopping_items').insert(rows(false))
      if (isMissingSection(result)) {
        // Its section was deleted meanwhile: the items still go on the list, in the top area.
        result = await supabase.from('shopping_items').insert(rows(true))
      }
      return classifyWrite(op, result)
    }
    case 'delete': {
      const result = await supabase.from('shopping_items').delete().eq('id', op.id)
      return classifyWrite(op, result)
    }
    case 'rename': {
      const result = await supabase.from('shopping_items').update({ name: op.name }).eq('id', op.id).select('id')
      return classifyWrite(op, {
        ...result,
        rowCount: result.data?.length,
      })
    }
    case 'position': {
      const fields = op.sectionId === undefined
        ? { position: op.position }
        : {
            position: op.position,
            section_id: op.sectionId,
          }
      let result = await supabase.from('shopping_items').update(fields).eq('id', op.id).select('id')
      if (isMissingSection(result)) {
        result = await supabase.from('shopping_items').update({
          position: op.position,
          section_id: null,
        }).eq('id', op.id).select('id')
      }
      return classifyWrite(op, {
        ...result,
        rowCount: result.data?.length,
      })
    }
  }
}

/** Shopping item changes made offline, sent in order when back online (PWA-007, D37). */
export const useShoppingOutbox = defineOutbox<ShoppingOp>({
  name: 'shopping',
  schema: shoppingOutboxSchema,
  run: runShoppingOp,
  summary: syncSummary,
  count: pendingChangeCount,
})
