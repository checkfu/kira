import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { SayOnMachine } from "./CodeRun.ts"
import { keptAs } from "./Drafts.ts"
import { GetMe } from "./Kira.ts"
import { Composer } from "./ui/uicontext/components/Composer.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// What its owner says to the agent of a session on their machine, from under its terminal: the
// words are typed in there as they would type them. Typing in the terminal itself stays as it is.

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: space.sm, minWidth: 0 },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
})

const MachineComposerMessage = UiSchema.TaggedEnum({
	Sent: { text: Schema.String, request: Schema.String },
	/** the machine has it: typed in, or held until its agent rests */
	Taken: { request: Schema.String, outcome: Schema.Literals(["sent", "queued"]) },
	NotTaken: { request: Schema.String, error: Schema.String },
})

export const MachineComposer = Html.component({
	name: "MachineComposer",
	props: Schema.Struct({
		session: Schema.String,
		/** its machine, by name */
		machine: Schema.String,
		/** how its agent stands; null before its machine has said */
		stands: Schema.NullOr(Schema.Literals(["working", "waiting", "idle"])),
	}),
	model: Schema.Struct({
		sending: Schema.NullOr(Outcome),
		/** what became of the last message */
		last: Schema.NullOr(Schema.Literals(["sent", "queued"])),
	}),
	message: MachineComposerMessage,
	queries: { me: { query: GetMe, args: () => ({}) } },
}).make({
	init: () => ({ sending: null, last: null }),
	update: ($, message) =>
		MachineComposerMessage.match(message, {
			Sent: ({ text, request }) =>
				$.evolve({ sending: pending(request), last: null }).run(
					SayOnMachine.make({ id: $.props.session, text }).pipe(
						Command.match({
							onSuccess: ({ outcome }) => MachineComposerMessage.Taken({ request, outcome }),
							onFailure: (error: string) => MachineComposerMessage.NotTaken({ request, error }),
						}),
					),
				),
			Taken: ({ request, outcome }) => $.evolve({ sending: accepted(request), last: outcome }),
			NotTaken: ({ request, error }) => $.evolve({ sending: refused(request, error) }),
		}),
	view: (h, model) => {
		const { session, machine, stands } = h.props
		return h.div.attrs(sx(styles.root)).children(
			// it goes in once its agent rests: then there is nothing left to say of it
			model.last === "queued" &&
				stands === "working" &&
				h.p
					.key("held")
					.attrs({ role: "status", ...sx(styles.note) })
					.children(`Your message waits on ${machine}. It is typed in when the agent is done.`),
			Composer(h, {
				key: "composer",
				props: {
					label: "Message the agent",
					agentId: `code-composer:${session}`,
					...keptAs(h.queries.me, `code:${session}`),
					placeholder:
						stands === "waiting"
							? "Answer in the terminal first…"
							: stands === "working"
								? "Queue another message…"
								: "Tell the agent what to do next…",
					busy: stands === "working",
					disabledReason: stands === "waiting" ? "Answer in the terminal first." : null,
					hints: false,
					outcome: model.sending,
				},
				onEmit: (event) =>
					event._tag === "Sent"
						? MachineComposerMessage.Sent({ text: event.text, request: event.request ?? "send" })
						: undefined,
			}),
		)
	},
})
