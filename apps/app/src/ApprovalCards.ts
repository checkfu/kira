import type { Approval as HeldCommand } from "@kira/board/Approvals"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import {
	nameOf,
	actorsOf,
	Agents,
	AgentNames,
	AnswerApproval,
	ApprovalsOf,
	failureText,
	GetMe,
	People,
	RefreshAll,
} from "./Kira.ts"
import type { Actor } from "./Issue.ts"
import { Approval } from "./ui/uicontext/components/Approval.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { text } from "./text.stylex.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"

const styles = stylex.create({
	none: {
		margin: 0,
		paddingBlock: 24,
		textAlign: "center",
		fontSize: text.base,
		color: color.muted,
	},
	list: { display: "flex", flexDirection: "column", gap: 8, paddingBlockEnd: 8 },
})

const CHOICES = [
	{ id: "yes", label: "Approve", answered: "Approved", primary: true },
	{ id: "no", label: "Deny", answered: "Denied", dismiss: true },
] as const

/** Who asks: "Ada via Claude", or "Ada via an agent" when the app gave no name. */
const askerOf = (approval: HeldCommand, actors: ReadonlyArray<Actor>) =>
	`${nameOf(actors, approval.for)} via ${approval.client ?? "an agent"}`

/** What a settled approval tells the person who answered. */
const settledText = (approval: HeldCommand) =>
	approval.state === "used"
		? (approval.result ?? "Done.")
		: approval.state === "failed"
			? `It didn't run: ${approval.result ?? "the board refused it."}`
			: approval.state === "withdrawn"
				? "Withdrawn: the agent was disconnected."
				: approval.state === "expired"
					? "It expired before anyone answered: nothing ran."
					: "Denied: nothing ran."

const ApprovalCardsMessage = UiSchema.TaggedEnum({
	Picked: { id: Schema.String, yes: Schema.Boolean },
	Answered: { id: Schema.String, text: Schema.String, failed: Schema.Boolean },
	Refreshed: {},
})

/**
 * Commands an agent sent that wait for a person's yes, oldest first, at the
 * top of the inbox. The card shows why it was held and the command word for
 * word, as it will run; any member may approve or deny it.
 */
/** A start runs a person's own coding tool on their machine: only they answer it. */
const theirsAlone = (approval: HeldCommand) => approval.command === "CodeStart"

export const ApprovalCards = Html.component({
	name: "ApprovalCards",
	/** what to say when nothing waits; null shows nothing, for a list that has rows of its own */
	props: Schema.Struct({ whenNone: Schema.NullOr(Schema.String) }),
	model: Schema.Struct({ outcome: Schema.NullOr(Outcome) }),
	message: ApprovalCardsMessage,
	queries: {
		approvals: { query: ApprovalsOf, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		agents: { query: Agents, args: () => ({}) },
		// every member's agents, by name: someone else's agent is named like your own
		named: { query: AgentNames, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
	},
}).make({
	init: () => ({ outcome: null }),
	update: ($, message) =>
		ApprovalCardsMessage.match(message, {
			Picked: ({ id, yes }) =>
				$.evolve({ outcome: pending(id) }).run(
					AnswerApproval.make({ id, yes }).pipe(
						Command.match({
							onSuccess: (settled) =>
								ApprovalCardsMessage.Answered({
									id,
									text: settledText(settled),
									failed: settled.state === "failed",
								}),
							onFailure: (failure) =>
								ApprovalCardsMessage.Answered({ id, text: failureText(failure), failed: true }),
						}),
					),
				),
			Answered: ({ id, text, failed }) =>
				$.evolve({ outcome: failed ? refused(id, text) : accepted(id) })
					.send(
						ToastProvider,
						showToast({
							id: `approval:${id}`,
							title: text,
							variant: failed ? "danger" : "success",
						}),
					)
					// a yes can file, change or archive records: every screen reads again
					.run(RefreshAll.make({}).pipe(Command.as(ApprovalCardsMessage.Refreshed()))),
			Refreshed: () => $.model,
		}),
	view: (h, model) => {
		const open = Option.getOrElse(
			AsyncResult.value(h.queries.approvals),
			(): ReadonlyArray<HeldCommand> => [],
		).filter((approval) => approval.state === "asked")
		const actors = actorsOf(h.queries.people, h.queries.agents, h.queries.named)
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))?.email
		return open.length === 0
			? h.props.whenNone === null
				? h.div.attrs({ hidden: "" })
				: h.p.attrs(sx(styles.none)).children(h.props.whenNone)
			: h.section.attrs({ "aria-label": "Waiting for a yes", ...sx(styles.list) }).children(
					...open.map((approval) =>
						Approval(h, {
							key: `approval:${approval.id}`,
							props: {
								id: approval.id,
								title: approval.why,
								fields: [
									// who asked the agent for it, read from their message as this card is read
									...(approval.asked === undefined
										? []
										: [
												{
													label: "Asked by",
													value: approval.asked.words,
													...(approval.asked.path === null ? {} : { href: approval.asked.path }),
												},
											]),
									{
										label: theirsAlone(approval) ? "Starts" : "Command",
										value: approval.shown,
										kind: "code",
									},
								],
								digest: approval.id,
								actor: { id: approval.agent, name: askerOf(approval, actors), kind: "agent" },
								tool: approval.command,
								choices: CHOICES,
								can: !theirsAlone(approval) || approval.for === me ? ["answer"] : [],
								whoMayAnswer: theirsAlone(approval)
									? `Only ${nameOf(actors, approval.for)}: it runs on their machine`
									: "Any member",
								state: { _tag: "Pending" },
								listed: true,
								outcome: model.outcome,
							},
							onEmit: only({
								RequestedPick: ({ choice }) =>
									ApprovalCardsMessage.Picked({ id: approval.id, yes: choice === "yes" }),
							}),
						}),
					),
				)
	},
})
