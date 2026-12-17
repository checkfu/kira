import { STEP_WORDS, stepsInOrder } from "@kira/board/AutomationOrder"
import type { AutomationVersion, Definition } from "@kira/board/Automations"
import * as stylex from "@stylexjs/stylex"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { flow, FlowHead, stepIcon, stepTint, triggerIcon } from "./AutomationFlow.ts"
import { unnamed } from "./AutomationForm.ts"
import { inWords, stepSentenceParts, stepTitle, wayWords } from "./AutomationSteps.ts"
import { capitalized } from "./ScheduleWords.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"

// A version drawn to be read, as the kit's flow diagram draws a workflow: what starts it on the
// first card, each step a card under it, a line from each to the next. The automation's page adds
// what may be done to a step; a version's own page adds what changed in it.

const indent = stylex.create({
	d0: { paddingInlineStart: 0 },
	d1: { paddingInlineStart: 20 },
	d2: { paddingInlineStart: 40 },
	d3: { paddingInlineStart: 60 },
	d4: { paddingInlineStart: 80 },
})
const DEPTH = [indent.d0, indent.d1, indent.d2, indent.d3, indent.d4]

const styles = stylex.create({
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	problem: { margin: 0, fontSize: font.sm, color: color.danger },
})

/** One step, as what is drawn on its card is told of it. */
export interface FlowStep {
	readonly name: string
	readonly kind: Definition["steps"][string]["kind"]
	/** what it is called: its name in words, or its kind when it was never named */
	readonly called: string
	/** it was never named, so its number says which it is */
	readonly bare: boolean
	/** where it comes, from 1 */
	readonly number: number
}

export const VersionFlow = <M>(
	h: Html.H<M>,
	options: {
		readonly version: Pick<AutomationVersion, "definition" | "problems">
		/** what starts it, in words */
		readonly starts: string
		/** another automation's title, for a step that runs one */
		readonly titled: (automation: string) => string | undefined
		/** the face of the bot a step runs as */
		readonly face: (bot: string) => View.Content<M>
		/** a bot's name, by its id; none when the page doesn't say, and the step then says "its bot" */
		readonly named?: ((bot: string) => string | undefined) | undefined
		/** the app a connection is, by its id, for a tool step's card; none when the page doesn't
		 * say, and the step then says the connection's id */
		readonly connected?: ((connection: string) => string | undefined) | undefined
		/** its name, where a press does something; plain words otherwise */
		readonly title?: ((step: FlowStep) => View.Content<M>) | undefined
		/** at the end of its head */
		readonly end?: ((step: FlowStep) => View.Content<M> | false) | undefined
		/** under what it does */
		readonly after?: ((step: FlowStep) => View.Content<M> | false) | undefined
	},
): View.Content<M> => {
	const { definition, problems } = options.version
	return h.div.attrs(sx(flow.board)).children(
		h.div.attrs(sx(flow.card)).children(
			FlowHead(h, {
				icon: triggerIcon(definition.trigger.kind),
				start: true,
				kind: "Starts",
				title: h.p.attrs(sx(flow.title)).children(options.starts),
			}),
		),
		h.ol.attrs({ "aria-label": "Steps", ...sx(flow.list) }).children(
			stepsInOrder(definition).map(({ name, step, depth, via, ways }, at) => {
				// a step never named reads as its kind, once: "Bot", not "Bot" then "bot"
				const bare = unnamed(name, step.kind)
				const called = stepTitle(name, step.kind)
				const wrong = problems.filter((problem) => problem.step === name)
				const drawn: FlowStep = { name, kind: step.kind, called, bare, number: at + 1 }
				return h.li
					.key(name)
					.attrs({
						"aria-label": `Step ${at + 1}, ${called}`,
						...sx(flow.joint, DEPTH[Math.min(depth, DEPTH.length - 1)]),
					})
					.children(
						h.span.attrs({ "aria-hidden": "true", ...sx(flow.line) }),
						h.div.attrs(sx(flow.card, wrong.length > 0 && flow.cardProblem)).children(
							FlowHead(h, {
								icon: stepIcon(step.kind),
								tint: stepTint(step.kind),
								// a bot's step is its bot's: its face, as the bot's own pages show it
								face: step.kind === "agent" ? options.face(step.bot ?? definition.bot) : undefined,
								// its number and kind, and the way it is reached when off the main path.
								// The kind is not said twice. SEEN: a step named "bot" read "bot bot"
								kind: [
									`Step ${at + 1}`,
									bare || STEP_WORDS[step.kind].toLowerCase() === called.toLowerCase()
										? null
										: capitalized(STEP_WORDS[step.kind]),
									via === null ? null : inWords(definition, via),
								].filter((part) => part !== null),
								title: options.title?.(drawn) ?? h.p.attrs(sx(flow.title)).children(called),
								end: options.end?.(drawn),
							}),
							h.p
								.attrs(sx(flow.sentence))
								.children(
									stepSentenceParts(
										definition,
										step,
										options.titled,
										options.named,
										options.connected,
									).map((part, index) =>
										part.filled
											? h.span.key(String(index)).attrs(sx(flow.filled)).children(part.words)
											: h.span.key(String(index)).children(part.words),
									),
								),
							wrong.map((problem, index) =>
								h.p
									.key(String(index))
									.attrs({ role: "alert", ...sx(styles.problem) })
									.children(problem.why),
							),
							// a path to a step shown elsewhere, or to the end: said, not left out
							ways
								.filter((way) => !way.under)
								.map((way, index) =>
									h.p
										.key(`way:${index}`)
										.attrs(sx(styles.note))
										.children(wayWords(definition, way)),
								),
							options.after?.(drawn),
						),
					)
			}),
		),
	)
}
