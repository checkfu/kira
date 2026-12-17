import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { isGroup } from "@kira/board/ApprovalGroups"
import { ApprovalGroup } from "./ApprovalGroup.ts"
import { ApprovalCards } from "./ApprovalCards.ts"
import { ApprovalsOf } from "./Kira.ts"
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

const styles = stylex.create({
	column: { padding: 24 },
	settled: { margin: 0, fontSize: font.base, color: color.muted },
	link: { color: color.fg, textDecoration: "underline" },
})

/** What the page says once it is answered: the words, and the path of what came of it. */
const settledSaid = (answer: typeof Answer.Type): SaidWithPath =>
	answer._tag === "Here"
		? saidWithPath(answer.said)
		: { words: "This no longer waits for approval.", path: null }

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
	queries: { approvals: { query: ApprovalsOf, args: () => ({}) } },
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
		const approvals = Option.getOrUndefined(AsyncResult.value(h.queries.approvals))
		const approval = approvals?.find((each) => each.id === h.props.id)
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
									h.p.attrs({ role: "status", ...sx(styles.settled) }).children(
										settledSaid(model.answer).words,
										// what it made is a page to open, not a path to read
										settledSaid(model.answer).path !== null &&
											h.a
												.attrs({
													href: settledSaid(model.answer).path ?? "",
													...sx(styles.link),
												})
												.children(" Open it"),
									),
					),
				),
		})
	},
})
