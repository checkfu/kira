import { askedTogether, groupOf } from "@kira/board/ApprovalGroups"
import type { Approval as HeldCommand } from "@kira/board/Approvals"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ApprovalCards, askerOf } from "./ApprovalCards.ts"
import { actorsOf, ApprovalsOf, BotNames, Bots, GetMe, People } from "./Kira.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, weight } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

// Many requests of one kind from one bot, open as one beside the inbox: what they ask for together,
// and under it each with its own answer.

const styles = stylex.create({
	head: { paddingBlockEnd: 16 },
	title: {
		margin: 0,
		fontSize: font.lg,
		fontWeight: weight.semibold,
		color: color.fg,
		overflowWrap: "anywhere",
	},
	line: { margin: 0, marginBlockStart: 4, fontSize: font.base, color: color.muted },
	said: { margin: 0, paddingBlock: 8, fontSize: font.base, color: color.fg },
})

const ApprovalGroupMessage = UiSchema.TaggedEnum({
	/** one of them was answered: what came of it */
	Settled: { said: Schema.String },
})

const openOf = (
	approvals: AsyncResult.AsyncResult<ReadonlyArray<HeldCommand>, unknown>,
	id: string,
): ReadonlyArray<HeldCommand> =>
	Option.getOrElse(stillOpen(approvals), (): ReadonlyArray<HeldCommand> => []).filter(
		(approval) => approval.state === "asked" && groupOf(approval) === id,
	)

export const ApprovalGroup = Html.component({
	name: "ApprovalGroup",
	props: Schema.Struct({ id: Schema.String }),
	/** what came of the last one answered here */
	model: Schema.Struct({ said: Schema.NullOr(Schema.String) }),
	message: ApprovalGroupMessage,
	queries: {
		approvals: { query: ApprovalsOf, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		named: { query: BotNames, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({ said: null }),
	update: ($, message) =>
		ApprovalGroupMessage.match(message, {
			Settled: ({ said }) => $.evolve({ said }),
		}),
	view: (h, { said }) => {
		const [first, ...others] = openOf(h.queries.approvals, h.props.id)
		return h.div.children(
			first === undefined
				? said === null &&
						!AsyncResult.isInitial(h.queries.approvals) &&
						h.p
							.key("none")
							.attrs({ role: "status", ...sx(styles.line) })
							.children("These no longer wait for approval.")
				: h.section
						.key("group")
						.attrs({ "aria-label": askedTogether([first, ...others]) })
						.children(
							h.div
								.attrs(sx(styles.head))
								.children(
									h.h2.attrs(sx(styles.title)).children(askedTogether([first, ...others])),
									h.p
										.attrs(sx(styles.line))
										.children(
											`Asked by ${askerOf(first, actorsOf(h.queries.people, h.queries.bots, h.queries.named), Option.getOrUndefined(stillOpen(h.queries.me))?.email)}${others.length === 0 ? "" : `, in ${others.length + 1} requests`}`,
										),
									...[...new Set([first, ...others].map(({ why }) => why))].map((why) =>
										h.p.key(why).attrs(sx(styles.line)).children(why),
									),
								),
							ApprovalCards(h, {
								key: "each",
								props: { whenNone: null, together: h.props.id },
								onEmit: only({
									Settled: ({ said: came }) => ApprovalGroupMessage.Settled({ said: came }),
								}),
							}),
						),
			// below them: a line that came in above would move every answer under the press
			said !== null &&
				h.p
					.key("said")
					.attrs({ role: "status", ...sx(styles.said) })
					.children(said),
		)
	},
})
