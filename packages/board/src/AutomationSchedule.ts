import type { Trigger } from "./AutomationDefinition.ts"
import { dayIn, nextSlot, parseCron } from "./Cron.ts"

export const scheduleEnded = (through: string | undefined, zone: string, at: number) =>
	through !== undefined && dayIn(zone, at) > Number(through.replaceAll("-", ""))

/** Only recurring schedules can skip ahead. An unspent reminder stays due even when late. */
export const slotsOf = (trigger: Extract<Trigger, { readonly kind: "schedule" }>, now?: number) => {
	const { once = null, timezone } = trigger
	const cron = once === null ? parseCron(trigger.cron) : undefined
	return (lastSlot: number, at = lastSlot): number | undefined => {
		if (once !== null) {
			return once > lastSlot ? once : undefined
		}
		if (
			cron === undefined ||
			(now !== undefined && scheduleEnded(trigger.through, timezone, now))
		) {
			return undefined
		}
		const slot = nextSlot(cron, timezone, Math.max(lastSlot, at))
		return slot !== undefined && scheduleEnded(trigger.through, timezone, slot) ? undefined : slot
	}
}
