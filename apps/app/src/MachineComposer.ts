import { WorkFile } from "@kira/board/MachineWords"
import * as stylex from "@stylexjs/stylex"
import { Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { changedNamed } from "./CodeNames.ts"
import { promptsNamed, promptsOf } from "./CodePrompts.ts"
import { SayOnMachine } from "./CodeRun.ts"
import { keptAs } from "./Drafts.ts"
import { GetMe, ProjectGet } from "./Kira.ts"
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

/** A picture picked in the composer, by its id there. */
const Held = Schema.Struct({ id: Schema.String, file: Schema.instanceOf(globalThis.File) })

const MachineComposerMessage = UiSchema.TaggedEnum({
	/** `files`: the pictures that go with it, by the composer's ids for them */
	Sent: { text: Schema.String, files: Schema.Array(Schema.String), request: Schema.String },
	/** the pictures picked changed: `ids` is the list now, `added` the new ones */
	Attached: { ids: Schema.Array(Schema.String), added: Schema.Array(Held) },
	/** the machine has it: typed in, or held until its agent rests */
	Taken: { request: Schema.String, outcome: Schema.Literals(["sent", "queued"]) },
	/** the letters after an "@" being typed; null once none are */
	Named: { query: Schema.NullOr(Schema.String) },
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
		/** the files its work changed, as its machine last said: what "@" offers */
		changed: Schema.Array(WorkFile),
		/** its project, whose saved prompts "/" offers; null for none */
		project: Schema.NullOr(Schema.String),
	}),
	model: Schema.Struct({
		sending: Schema.NullOr(Outcome),
		/** what became of the last message */
		last: Schema.NullOr(Schema.Literals(["sent", "queued"])),
		/** the pictures picked, until the message goes */
		held: Schema.Array(Held),
		naming: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	}),
	message: MachineComposerMessage,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		project: { query: ProjectGet, args: ({ props }) => promptsOf(props.project) },
	},
}).make({
	init: () => ({ sending: null, last: null, held: [], naming: null }),
	update: ($, message) =>
		MachineComposerMessage.match(message, {
			Sent: ({ text, files, request }) =>
				$.evolve({ sending: pending(request), last: null }).run(
					SayOnMachine.make({
						id: $.props.session,
						text,
						files: files.flatMap((id) => $.model.held.find((held) => held.id === id)?.file ?? []),
					}).pipe(
						Command.match({
							onSuccess: ({ outcome }) => MachineComposerMessage.Taken({ request, outcome }),
							onFailure: (error: string) => MachineComposerMessage.NotTaken({ request, error }),
						}),
					),
				),
			Attached: ({ ids, added }) =>
				$.evolve({ held: (held) => [...held, ...added].filter((one) => ids.includes(one.id)) }),
			Taken: ({ request, outcome }) =>
				$.evolve({ sending: accepted(request), last: outcome, held: [] }),
			Named: ({ query }) => $.evolve({ naming: query }),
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
					.children(
						`Your message waits on ${machine}, and is lost if its connection restarts. It is typed in when the agent is done.`,
					),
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
					names: { query: model.naming, items: changedNamed(h.props.changed, model.naming) },
					commands: promptsNamed(h.queries.project),
					attachments: true,
					outcome: model.sending,
				},
				onEmit: (event) =>
					event._tag === "Sent"
						? MachineComposerMessage.Sent({
								text: event.text,
								files: (event.files ?? []).map((file) => file.id),
								request: event.request ?? "send",
							})
						: event._tag === "Attached"
							? MachineComposerMessage.Attached({
									ids: (event.files ?? []).map((file) => file.id),
									added: event.added ?? [],
								})
							: event._tag === "Named"
								? MachineComposerMessage.Named({ query: event.query })
								: undefined,
			}),
		)
	},
})
