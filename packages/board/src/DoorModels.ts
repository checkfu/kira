import { refusal } from "./Refused.ts"

/** The models the agent service lists, each with what a million tokens of it cost; null where it has no price. */
type Models = ReadonlyMap<string, number | null>

/**
 * What a person is to be told of the price of models a bot names: null when each is known to cost no
 * more than the one the bot runs on (`runsOn`; null is the service's first). One whose price is not
 * known says so, or it would be a step on the way to a dearer one that nobody was asked about.
 */
export const priceAsked = (
	named: ReadonlyArray<string>,
	runsOn: string | null,
	models: Models | undefined,
	/** what it is weighed against, in words */
	than = "the model it has",
): string | null => {
	if (named.length === 0) {
		return null
	}
	if (models === undefined) {
		throw refusal("Unavailable", "The agent service couldn't say which models it has just now.")
	}
	const [usual] = models.values()
	const costNow = runsOn === null ? usual : models.get(runsOn)
	const prices = named.map((model) => {
		const cost = models.get(model)
		if (cost === undefined) {
			throw refusal(
				"BadInput",
				`The agent service has no model ${model}. It has: ${[...models.keys()].slice(0, 50).join(", ")}.`,
			)
		}
		return cost
	})
	return costNow === undefined || costNow === null || prices.includes(null)
		? `Not known, so it may cost more than ${than}`
		: prices.some((cost) => cost !== null && cost > costNow)
			? `Costs more than ${than}`
			: null
}
