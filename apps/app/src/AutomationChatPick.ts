import type { NamedEvent } from "@kira/board/AutomationEvents"
import type { FormCondition, FormTrigger } from "./AutomationForm.ts"

// The channel a message is in and whom it mentions, picked beside the event and kept as ids among
// the trigger's conditions: the same ones a person sees, and may change, under "Only if".

/** Which one thing a message's event leaves to pick, and the condition that keeps it. */
export const CHAT_PICKS = {
	channel: { field: "home", op: "is", asks: { field: "home_type", value: "channel" } },
	mentions: { field: "mentions", op: "has", asks: { field: "mentioned", value: true } },
} as const
export type ChatPick = keyof typeof CHAT_PICKS

const isPicked = (pick: ChatPick, condition: FormCondition): boolean =>
	condition.field === CHAT_PICKS[pick].field && condition.op === CHAT_PICKS[pick].op

/** The one picked, "" for any; null when the event is not about one. */
export const chatPicked = (trigger: FormTrigger, pick: ChatPick): string | null => {
	const { asks } = CHAT_PICKS[pick]
	return trigger.on === "message" &&
		trigger.conditions.some(
			({ field, op, value }) => field === asks.field && op === "is" && value === asks.value,
		)
		? String(trigger.conditions.find((condition) => isPicked(pick, condition))?.value ?? "")
		: null
}

/** The condition that keeps the one picked; undefined while any will do. */
export const chatPickedBy = (trigger: FormTrigger, pick: ChatPick): FormCondition | undefined =>
	(chatPicked(trigger, pick) ?? "") === ""
		? undefined
		: trigger.conditions.find((condition) => isPicked(pick, condition))

/** The trigger with another one picked, or with any ("") again. */
export const pickInChat = (trigger: FormTrigger, pick: ChatPick, id: string): FormTrigger => {
	const { field, op } = CHAT_PICKS[pick]
	const others = trigger.conditions.filter((condition) => !isPicked(pick, condition))
	return {
		...trigger,
		conditions: id === "" ? others : [...others, { field, op, value: id }],
	}
}

/** Whether a condition means the same once another event is picked: a channel is one only in a channel. */
export const stillAsked = (event: NamedEvent, condition: FormCondition): boolean =>
	event.on !== "message" ||
	condition.field !== "home" ||
	!event.implied.some(({ field, is }) => field === "home_type" && is !== "channel")
