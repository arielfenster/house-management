/**
 * How one queued offline change ended when sent (PWA-007/008, D37):
 * - done: applied (or already applied)
 * - skipped: no longer applies because someone else changed the same thing first (their change wins)
 * - network: the server could not be reached; keep the change and try again later
 * - failed: the server refused it for another reason; dropped, with a notice
 */
export type OpOutcome = 'done' | 'skipped' | 'network' | 'failed'
