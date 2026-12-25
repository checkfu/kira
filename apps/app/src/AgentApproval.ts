import * as stylex from "@stylexjs/stylex"
import { runWritten } from "@kira/board/Approvals"
import { CodeChange } from "@kira/board/CodeFeed"
import type { AgentAsk } from "@kira/board/CodeFeed"
import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { leftOutOf } from "./CallReading.ts"
import { PickCodeAsk } from "./CodeRun.ts"
import type { ApprovalStanding } from "./CodeRun.ts"
import { plural } from "./Plural.ts"
import { Approval } from "./ui/uicontext/components/Approval.ts"
import type { ApprovalChoice } from "./ui/uicontext/components/Approval.ts"
import { Diff } from "./ui/uicontext/components/Diff.ts"
import { languageOfPath } from "./ui/uicontext/components/domain/Syntax.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// What an agent that is not in a terminal asks about one of its calls, tied to that call: the ways
// the agent itself offered, worded and ordered the same for every agent (Allow once, Always allow,
// Deny), and, once answered, a quiet badge in its place. Only the session's person answers.

const styles = stylex.create({
	badge: {
		margin: 0,
		display: "flex",
		gap: space.xs,
		fontSize: font.sm,
		color: color.muted,
	},
	// one of several answered says which, on a line
	about: {
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		color: color.faint,
	},
	needs: { color: color.warning, fontWeight: 500 },
	changes: { display: "flex", flexDirection: "column", gap: space.sm },
})

type Kind = AgentAsk["choices"][number]["kind"]

/** How each kind of answer reads on its button, and once it is given. */
const WORDS: Record<Kind, { readonly label: string; readonly answered: string }> = {
	allow_once: { label: "Allow once", answered: "Allowed once" },
	allow_always: { label: "Always allow", answered: "Always allowed" },
	reject_once: { label: "Deny", answered: "Denied" },
	reject_always: { label: "Always deny", answered: "Always denied" },
}

/** The order they show in: the main yes last, the no first, as a card's secondary choices are. */
const ORDER: ReadonlyArray<Kind> = ["reject_always", "reject_once", "allow_always", "allow_once"]

/** The agent's own ways to answer, as the card's choices: only the kinds it offered, one of each. */
export const choicesOf = (ask: AgentAsk): ReadonlyArray<ApprovalChoice> =>
	ORDER.flatMap((kind) => {
		const offered = ask.choices.find((choice) => choice.kind === kind)
		return offered === undefined
			? []
			: [
					{
						id: offered.id,
						label: WORDS[kind].label,
						answered: WORDS[kind].answered,
						...(kind === "allow_once" ? { primary: true } : {}),
						...(kind === "reject_once" ? { dismiss: true } : {}),
					},
				]
	})

const Message = UiSchema.TaggedEnum({
	/** a way was pressed */
	Picked: { option: Schema.String },
	/** the machine took the answer, or the server said why not */
	Answered: { failed: Schema.Boolean, text: Schema.String },
})

/**
 * All that a yes would run, under the title: nothing where the title says it already. A title draws
 * spaces and line breaks as one space, and two lines are two commands.
 */
export const inFullOf = ({ title, input }: { readonly title: string; readonly input: string }) =>
	input === title && !/\s{2}|[^\S ]/u.test(input)
		? []
		: [{ label: "In full", value: runWritten(input), kind: "code" as const }]

export const AgentApproval = Html.component({
	name: "AgentApproval",
	props: Schema.Struct({
		session: Schema.String,
		ask: Schema.Struct({
			id: Schema.String,
			choices: Schema.Array(
				Schema.Struct({
					id: Schema.String,
					name: Schema.String,
					kind: Schema.Literals(["allow_once", "allow_always", "reject_once", "reject_always"]),
				}),
			),
			/** the folder the call names, where that isn't the session's own */
			folder: Schema.optional(Schema.String),
		}),
		/** the call it is about, as its row says it */
		title: Schema.String,
		/** all that a yes would run: said under the title where the title is not already all of it */
		input: Schema.String,
		/** the call as everybody reads it, for the line that stands once it is answered */
		said: Schema.String,
		/** what a yes would change in files, as far as its agent says it */
		changes: Schema.Array(CodeChange),
		/** how many more changes it is for than those */
		moreChanges: Schema.Int,
		standing: Schema.Literals(["Waiting", "Allowed", "Denied", "Unanswered"]),
		/** whose yes it is, when the reader's own is not */
		owner: Schema.NullOr(Schema.String),
	}),
	model: Schema.Struct({ outcome: Schema.NullOr(Outcome) }),
	message: Message,
}).make({
	init: () => ({ outcome: null }),
	update: ($, message) =>
		Message.match(message, {
			Picked: ({ option }) =>
				// one answer is sent once: nothing while it is on its way
				$.model.outcome?._tag === "Pending"
					? $.model
					: $.evolve({ outcome: pending($.props.ask.id) }).run(
							PickCodeAsk.make({ id: $.props.session, ask: $.props.ask.id, option }).pipe(
								Command.match({
									onSuccess: () => Message.Answered({ failed: false, text: "" }),
									onFailure: (why) => Message.Answered({ failed: true, text: why }),
								}),
							),
						),
			Answered: ({ failed, text }) =>
				$.evolve({
					outcome: failed ? refused($.props.ask.id, text) : accepted($.props.ask.id),
				}),
		}),
	view: (h, model) => {
		const standing: ApprovalStanding = h.props.standing
		if (standing !== "Waiting") {
			return h.p
				.attrs({
					role: "status",
					"aria-label": `${h.props.title}: ${standing}`,
					...sx(styles.badge),
				})
				.children(
					standing === "Allowed"
						? "Allowed"
						: standing === "Denied"
							? "Denied"
							: "Not answered: its turn ended first",
					h.props.said !== "" && h.span.attrs(sx(styles.about)).children(`· ${h.props.said}`),
				)
		}
		const mine = h.props.owner === null
		/** what a yes is for that the card does not show */
		const unsaid = [
			...leftOutOf(
				[
					h.props.title,
					h.props.input,
					...h.props.changes.flatMap(({ path, edits }) => [
						path,
						...edits.flatMap(({ before, after }) => [before, after]),
					]),
				].join("\n"),
				mine,
			),
			...(h.props.changes.some(({ cut }) => cut)
				? ["The change is too long to show whole here."]
				: []),
			...(h.props.moreChanges > 0
				? [`${plural(h.props.moreChanges, "more change is", "more changes are")} not shown here.`]
				: []),
		]
		return h.div.attrs({ role: "group", "aria-label": `Approval for ${h.props.title}` }).children(
			// anyone else reads on the card whose yes it is
			mine && h.p.attrs(sx(styles.badge, styles.needs)).children("Needs you"),
			Approval(h, {
				key: `approval:${h.props.ask.id}`,
				props: {
					id: h.props.ask.id,
					title: runWritten(h.props.title),
					fields: [
						...(h.props.ask.folder === undefined
							? []
							: [
									{
										label: "In the folder",
										value: runWritten(h.props.ask.folder),
										kind: "code" as const,
									},
								]),
						...inFullOf(h.props),
					],
					warnings: unsaid,
					digest: h.props.ask.id,
					actor: { id: h.props.session, name: "The agent", kind: "agent" },
					choices: choicesOf(h.props.ask),
					can: mine ? ["answer"] : [],
					whoMayAnswer: `Only ${h.props.owner ?? "its person"}: it's their session`,
					state: { _tag: "Pending" },
					listed: true,
					askedAbove: true,
					outcome: model.outcome,
				},
				slots: {
					// the change itself, right over the answers: a path alone doesn't say what a yes is for
					beforeAnswer:
						h.props.changes.length > 0 &&
						h.div.attrs(sx(styles.changes)).children(
							...h.props.changes.flatMap((change, file) =>
								change.edits.map((edit, at) =>
									Diff(h, {
										key: `change:${file}:${at}`,
										props: {
											id: `${h.props.ask.id}:${file}:${at}`,
											agentId: `ask-change:${h.props.ask.id}:${file}:${at}`,
											before: edit.before,
											after: edit.after,
											...(change.whole ? {} : { piece: true }),
											title: change.path,
											language: languageOfPath(change.path),
											layout: "unified",
										},
									}),
								),
							),
							// said again under the last of them: many changes put what heads the card out of sight
							...unsaid.map((text) => InlineNotice(h, { tone: "warning", text })),
						),
				},
				onEmit: only({
					RequestedPick: ({ choice }) => Message.Picked({ option: choice }),
				}),
			}),
		)
	},
})
