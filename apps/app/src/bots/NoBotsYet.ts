// What the empty list of bots says, by what stands between a person and their first bot.

/** What stands in the way of making a bot: nothing, a host not set up, one that did not answer, or no model. */
export type Standing =
	| { readonly _tag: "Ready" }
	| { readonly _tag: "NoHost" }
	| { readonly _tag: "Unreachable" }
	| { readonly _tag: "NoModels" }

/**
 * What stands in the way, from what the page read: a host that is connected and has no model to run
 * on is a key to add, never "no agent service": the service is there.
 */
export const blockedBy = (read: {
	readonly canMake: boolean
	readonly unreachable: boolean
	readonly keysConnected: boolean
}): Standing =>
	read.canMake
		? { _tag: "Ready" }
		: read.unreachable
			? { _tag: "Unreachable" }
			: read.keysConnected
				? { _tag: "NoModels" }
				: { _tag: "NoHost" }

/** What the empty list says under "You have no bots yet". */
export const noBotsHint = (standing: Standing): string => {
	switch (standing._tag) {
		case "Ready": {
			return "Make one, then say something to it."
		}
		case "NoModels": {
			return "Bots run on a model, and this workspace has no key for one yet. Add a key, then make your first bot."
		}
		case "Unreachable": {
			return "The agent service did not answer just now, so nothing can be made. Try again in a moment."
		}
		case "NoHost": {
			return "Bots need the agent service, which this workspace has not set up."
		}
	}
}
