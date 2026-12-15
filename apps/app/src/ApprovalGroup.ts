import { askedTogether, cameOf, countIn, groupOf, kindOf } from "@kira/board/ApprovalGroups"
import type { Approval as HeldCommand } from "@kira/board/Approvals"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ApprovalCards, askerOf } from "./ApprovalCards.ts"
import {
	actorsOf,
	AnswerApprovals,
	ApprovalsOf,
	BotNames,
	Bots,
	People,
	RefreshAll,
} from "./Kira.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { color, font, weight } from "./ui/uicontext/components/tokens.stylex.ts"

// Many requests of one kind from one bot, open as one beside the inbox: what they ask for together,
// one answer for all of them, and under it each with its own. An answer for all is each one's own
// answer, sent the same way for the requests that were on the page when it was pressed: one that
// came in since is not among them, and waits.

const styles = stylex.create({
	head: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "flex-start",
		justifyContent: "space-between",
		gap: 12,
		paddingBlockEnd: 16,
	},
	words: { minWidth: 0, flexGrow: 1, flexBasis: 240 },
	title: {
		margin: 0,
		fontSize: font.lg,
		fontWeight: weight.semibold,
		color: color.fg,
		overflowWrap: "anywhere",
	},
	line: { margin: 0, marginBlockStart: 4, fontSize: font.base, color: color.muted },
	answers: { display: "flex", gap: 8, marginInlineStart: "auto" },
	said: { margin: 0, paddingBlockEnd: 16, fontSize: font.base, color: color.fg },
})

/** Where the answer for all of them is. */
const Answer = Schema.Union([
	Schema.TaggedStruct("None", {}),
	/** on its way for `of` requests */
	Schema.TaggedStruct("Sent", { yes: Schema.Boolean, of: Schema.Int }),
	Schema.TaggedStruct("Said", { said: Schema.String }),
])

const ApprovalGroupMessage = UiSchema.TaggedEnum({
	/** one answer for the requests shown, by their ids */
	PickedAll: { yes: Schema.Boolean, ids: Schema.Array(Schema.String) },
	/** all of them are in: what came of it, and whether every one was taken and ran */
	AnsweredAll: { said: Schema.String, well: Schema.Boolean },
	/** one of them was answered by itself */
	Settled: { said: Schema.String },
	Refreshed: {},
})

const openOf = (
	approvals: AsyncResult.AsyncResult<ReadonlyArray<HeldCommand>, unknown>,
	id: string,
): ReadonlyArray<HeldCommand> =>
	Option.getOrElse(AsyncResult.value(approvals), (): ReadonlyArray<HeldCommand> => []).filter(
		(approval) => approval.state === "asked" && groupOf(approval) === id,
	)

export const ApprovalGroup = Html.component({
	name: "ApprovalGroup",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({ answer: Answer }),
	message: ApprovalGroupMessage,
	queries: {
		approvals: { query: ApprovalsOf, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		named: { query: BotNames, args: () => ({}) },
	},
}).make({
	init: () => ({ answer: { _tag: "None" as const } }),
	update: ($, message) =>
		ApprovalGroupMessage.match(message, {
			PickedAll: ({ yes, ids }) => {
				const asked = openOf($.queries.approvals, $.props.id).filter((each) =>
					ids.includes(each.id),
				)
				const [first] = asked
				if (first === undefined || $.model.answer._tag === "Sent") {
					return $.model
				}
				const counts = new Map(asked.map((each) => [each.id, countIn(each)]))
				const kind = kindOf(first)
				return $.evolve({ answer: { _tag: "Sent", yes, of: asked.length } }).run(
					AnswerApprovals.make({ ids: asked.map((each) => each.id), yes }).pipe(
						Command.map((answers) => {
							const came = answers.map((each) => ({
								count: counts.get(each.id) ?? 1,
								...(each._tag === "Settled"
									? { state: each.state, result: each.result }
									: { state: "not answered" as const, result: each.why }),
							}))
							return ApprovalGroupMessage.AnsweredAll({
								said: cameOf(kind, came),
								well: came.every(({ state }) => state === "used" || state === "denied"),
							})
						}),
					),
				)
			},
			AnsweredAll: ({ said, well }) =>
				$.evolve({ answer: { _tag: "Said", said } })
					.send(
						ToastProvider,
						showToast({
							id: `approval:${$.props.id}`,
							title: said,
							variant: well ? "success" : "danger",
						}),
					)
					// a yes makes or archives records: every screen reads again, once for all of them
					.run(RefreshAll.make({}).pipe(Command.as(ApprovalGroupMessage.Refreshed()))),
			Settled: ({ said }) => $.evolve({ answer: { _tag: "Said", said } }),
			Refreshed: () => $.model,
		}),
	view: (h, { answer }) => {
		const open = openOf(h.queries.approvals, h.props.id)
		const [first] = open
		if (answer._tag === "Sent") {
			return h.p
				.attrs({ role: "status", ...sx(styles.said) })
				.children(`${answer.yes ? "Approving" : "Denying"} ${answer.of} requests…`)
		}
		const ids = open.map((each) => each.id)
		const whys = [...new Set(open.map((each) => each.why))]
		return h.div.children(
			answer._tag === "Said" &&
				h.p
					.key("said")
					.attrs({ role: "status", ...sx(styles.said) })
					.children(answer.said),
			first === undefined
				? answer._tag === "None" &&
						!AsyncResult.isInitial(h.queries.approvals) &&
						h.p
							.key("none")
							.attrs({ role: "status", ...sx(styles.line) })
							.children("These no longer wait for approval.")
				: h.section
						.key("group")
						.attrs({ "aria-label": askedTogether(open) })
						.children(
							h.div.attrs(sx(styles.head)).children(
								h.div
									.attrs(sx(styles.words))
									.children(
										h.h2.attrs(sx(styles.title)).children(askedTogether(open)),
										h.p
											.attrs(sx(styles.line))
											.children(
												`Asked by ${askerOf(first, actorsOf(h.queries.people, h.queries.bots, h.queries.named))}${open.length === 1 ? "" : `, in ${open.length} requests`}`,
											),
										...whys.map((why) => h.p.key(why).attrs(sx(styles.line)).children(why)),
									),
								open.length > 1 &&
									h.div.attrs(sx(styles.answers)).children(
										Button(h, { size: "sm", emphasis: "outline" })
											.on("click", ApprovalGroupMessage.PickedAll({ yes: false, ids }))
											.children("Deny all"),
										Button(h, { size: "sm", tone: "primary" })
											.on("click", ApprovalGroupMessage.PickedAll({ yes: true, ids }))
											.children("Approve all"),
									),
							),
							ApprovalCards(h, {
								key: "each",
								props: { whenNone: null, together: h.props.id },
								onEmit: only({
									Settled: ({ said }) => ApprovalGroupMessage.Settled({ said }),
								}),
							}),
						),
		)
	},
})
