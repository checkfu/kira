import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { isGroup } from "@kira/board/ApprovalGroups"
import { ApprovalGroup } from "./ApprovalGroup.ts"
import type { Approval } from "@kira/board/Approvals"
import { ApprovalCards, settledText } from "./ApprovalCards.ts"
import { ApprovalsOf, GetMe, nameOf, People, peopleOf } from "./Kira.ts"
import { ApprovalsPastOf } from "./kira/Notices.ts"
import { saidWithPath } from "./SaidWithPath.ts"
import type { SaidWithPath } from "./SaidWithPath.ts"
import { inboxHref } from "./routes.ts"
import { FollowLink } from "./ui/uicontext/components/app/FollowLink.ts"
import { Page, PageColumn } from "./ui/uicontext/components/AppFrame.ts"
import { BesideProvider } from "./ui/uicontext/components/Beside.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { pageKeys } from "./ui/uicontext/components/PageKeys.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

const styles = stylex.create({
	column: { padding: 24 },
	settled: { margin: 0, fontSize: font.base, color: color.muted },
	link: { color: color.fg, textDecoration: "underline" },
})

/**
 * What the page says once it is settled: the words, and the path of what came of it. Answered
 * elsewhere, or by nobody in time, it says that too, while the board still lists it.
 */
const settledSaid = (
	answer: typeof Answer.Type,
	past: Approval | undefined,
	who: (email: string) => string,
): SaidWithPath =>
	answer._tag === "Here"
		? saidWithPath(answer.said)
		: past === undefined || past.state === "asked"
			? { words: "This no longer waits for approval.", path: null }
			: saidWithPath(
					`${past.answeredBy === null || past.state === "withdrawn" ? "" : `${who(past.answeredBy)} answered. `}${settledText(past)}`,
				)

const InboxApprovalMessage = UiSchema.TaggedEnum({
	PressedClose: {},
	/** its card was answered here: what came of it */
	Settled: { said: Schema.String },
})

/** Whether it was answered on this page: the board's list of what waits no longer holds it then. */
const Answer = Schema.Union([
	Schema.TaggedStruct("NotHere", {}),
	Schema.TaggedStruct("Here", { said: Schema.String }),
])

/**
 * A held command open beside the inbox: what is asked, in full, and its answers. Who may answer and
 * what an answer does are the card's own (ApprovalCards.ts). Once it is answered the page says what
 * came of it. Several of a kind from one bot open together (ApprovalGroup.ts).
 */
export const InboxApproval = Html.component({
	name: "InboxApproval",
	props: Schema.Struct({
		id: Schema.String,
	}),
	reads: { locale: localeSource },
	model: Schema.Struct({ answer: Answer }),
	message: InboxApprovalMessage,
	queries: {
		approvals: { query: ApprovalsOf, args: () => ({}) },
		// the latest, whatever became of them: one opened from an old notice may be over
		past: { query: ApprovalsPastOf, args: () => ({ take: 50 }) },
		people: { query: People, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({ answer: { _tag: "NotHere" as const } }),
	update: ($, message) =>
		InboxApprovalMessage.match(message, {
			PressedClose: () => $.run(FollowLink.make({ href: inboxHref() }).pipe(Command.asNoop)),
			Settled: ({ said }) => $.evolve({ answer: { _tag: "Here", said } }),
		}),
	subscriptions: () => [
		pageKeys([{ key: "Escape", message: InboxApprovalMessage.PressedClose() }]),
	],
	view: (h, model) => {
		const approvals = Option.getOrUndefined(stillOpen(h.queries.approvals))
		const approval = approvals?.find((each) => each.id === h.props.id)
		const me = Option.getOrUndefined(stillOpen(h.queries.me))?.email
		const settled = settledSaid(
			model.answer,
			Option.getOrUndefined(stillOpen(h.queries.past))?.find((each) => each.id === h.props.id),
			(email) => (email === me ? "You" : nameOf(peopleOf(h.queries.people), email)),
		)
		return BesideProvider(h, {
			key: "beside",
			props: {
				back: { href: inboxHref(), label: "Back to Inbox" },
				own: null,
			},
			view: () =>
				Page(
					h,
					{ trail: [{ label: "Approval" }] },
					PageColumn(
						h,
						{ style: styles.column },
						isGroup(h.props.id)
							? ApprovalGroup(h, { key: "group", props: { id: h.props.id } })
							: approval?.state === "asked"
								? ApprovalCards(h, {
										key: "approval",
										props: { whenNone: null, only: h.props.id },
										onEmit: only({
											Settled: ({ said }) => InboxApprovalMessage.Settled({ said }),
										}),
									})
								: approvals !== undefined &&
									(model.answer._tag === "Here" || !AsyncResult.isInitial(h.queries.past)) &&
									h.p.attrs({ role: "status", ...sx(styles.settled) }).children(
										settled.words,
										// what it made is a page to open, not a path to read
										settled.path !== null &&
											h.a
												.attrs({
													href: settled.path,
													...sx(styles.link),
												})
												.children(" Open it"),
									),
					),
				),
		})
	},
})
