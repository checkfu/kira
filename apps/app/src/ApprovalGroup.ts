import { askedTogether, groupOf, isOneAnswer, whyTogether } from "@kira/board/ApprovalGroups"
import type { Approval as HeldCommand } from "@kira/board/Approvals"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ApprovalCards, askerOf, cameTogether } from "./ApprovalCards.ts"
import {
	actorsOf,
	AnswerApprovals,
	ApprovalsOf,
	BotNames,
	Bots,
	GetMe,
	People,
	RefreshAll,
} from "./Kira.ts"
import { linksMade } from "./LinkMade.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { color, font, weight } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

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
	said: { margin: 0, paddingBlock: 8, fontSize: font.base, color: color.fg },
})

/** Where the answer for all of them is. */
const Answer = Schema.Union([
	Schema.TaggedStruct("None", {}),
	/** on its way for `of` requests */
	Schema.TaggedStruct("Sent", { yes: Schema.Boolean, of: Schema.Int }),
	/** in: what came of it, and the requests it settled, which a list read before it still holds */
	Schema.TaggedStruct("Said", { said: Schema.String, settled: Schema.Array(Schema.String) }),
])

const ApprovalGroupMessage = UiSchema.TaggedEnum({
	/** one answer for the requests shown, by their ids */
	PickedAll: { yes: Schema.Boolean, ids: Schema.Array(Schema.String) },
	/** all of them are in: what came of it, and whether every one was taken and ran */
	AnsweredAll: {
		said: Schema.String,
		well: Schema.Boolean,
		settled: Schema.Array(Schema.String),
		links: Schema.Array(Schema.String),
	},
	/** one of them was answered by itself */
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
	model: Schema.Struct({ answer: Answer }),
	message: ApprovalGroupMessage,
	queries: {
		approvals: { query: ApprovalsOf, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		named: { query: BotNames, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({ answer: { _tag: "None" as const } }),
	update: ($, message) =>
		ApprovalGroupMessage.match(message, {
			PickedAll: ({ yes, ids }) => {
				const asked = openOf($.queries.approvals, $.props.id).filter((each) =>
					ids.includes(each.id),
				)
				if (asked.length === 0 || $.model.answer._tag === "Sent") {
					return $.model
				}
				return $.evolve({ answer: { _tag: "Sent", yes, of: asked.length } }).run(
					AnswerApprovals.make({ ids: asked.map((each) => each.id), yes }).pipe(
						Command.map((answers) => {
							const { said, well, settled, links } = cameTogether(asked, answers)
							return ApprovalGroupMessage.AnsweredAll({ said, well, settled, links })
						}),
					),
				)
			},
			AnsweredAll: ({ said, well, settled, links }) => {
				const toasted = $.evolve({ answer: { _tag: "Said", said, settled } }).send(
					ToastProvider,
					showToast({
						id: `approval:${$.props.id}`,
						title: said,
						variant: well ? "success" : "danger",
					}),
				)
				// a yes makes or archives records: every screen reads again, once for all of them
				return (links.length === 0 ? toasted : toasted.send(ToastProvider, linksMade(links))).run(
					RefreshAll.make({}).pipe(Command.asNoop),
				)
			},
			Settled: ({ said }) => $.evolve({ answer: { _tag: "Said", said, settled: [] } }),
		}),
	view: (h, { answer }) => {
		const settled = answer._tag === "Said" ? answer.settled : []
		const open = openOf(h.queries.approvals, h.props.id).filter(({ id }) => !settled.includes(id))
		const [first] = open
		if (answer._tag === "Sent") {
			return h.p
				.attrs({ role: "status", ...sx(styles.said) })
				.children(`${answer.yes ? "Approving" : "Denying"} ${answer.of} requests…`)
		}
		const ids = open.map((each) => each.id)
		const whys = whyTogether(open)
		return h.div.children(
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
												`Asked by ${askerOf(first, actorsOf(h.queries.people, h.queries.bots, h.queries.named), Option.getOrUndefined(stillOpen(h.queries.me))?.email)}${open.length === 1 ? "" : `, in ${open.length} requests`}`,
											),
										...whys.map((why) => h.p.key(why).attrs(sx(styles.line)).children(why)),
									),
								open.length > 1 &&
									isOneAnswer(first) &&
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
			// below them: a line that came in above would move every answer under the press
			answer._tag === "Said" &&
				h.p
					.key("said")
					.attrs({ role: "status", ...sx(styles.said) })
					.children(answer.said),
		)
	},
})
