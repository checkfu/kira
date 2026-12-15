import type { Definition } from "./Automations.ts"

// An agent step may name its own bot. The graph cannot hold the agent's id and version on the host:
// Kira keeps the first and has to read the second, so a step's node carries a placeholder the
// runner replaces as it sends, as an action's address is (AutomationActWire.ts).

/** What stands for a step's bot in the graph: this and the bot's id. */
export const STEP_BOT_AT = "kira-step-bot:"

/** The placeholder naming a bot. */
export const stepBotAt = (bot: string) => `${STEP_BOT_AT}${bot}`

/** The bot a placeholder names, when it is one. */
export const botAtOf = (text: string): string | undefined =>
	text.startsWith(STEP_BOT_AT) ? text.slice(STEP_BOT_AT.length) : undefined

/**
 * The bots a definition's agent steps name apart from the automation's own, each once, in the
 * order the steps are written.
 */
export const stepBotsOf = (definition: Definition): ReadonlyArray<string> => [
	...new Set(
		Object.values(definition.steps).flatMap((step) =>
			step.kind === "agent" && step.bot !== undefined && step.bot !== definition.bot
				? [step.bot]
				: [],
		),
	),
]
