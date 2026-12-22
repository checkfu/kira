import type { Trigger } from "./AutomationDefinition.ts"
import { nextSlot, parseCron } from "./Cron.ts"

/** Only recurring schedules can skip ahead. An unspent reminder stays due even when late. */
export const slotsOf = (trigger: Extract<Trigger, { readonly kind: "schedule" }>) => {
	const { once = null, timezone } = trigger
	const cron = once === null ? parseCron(trigger.cron) : undefined
	return (lastSlot: number, at = lastSlot): number | undefined => {
		if (once !== null) {
			return once > lastSlot ? once : undefined
		}
		return cron === undefined ? undefined : nextSlot(cron, timezone, Math.max(lastSlot, at))
	}
}
