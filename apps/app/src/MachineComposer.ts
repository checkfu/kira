import { WorkFile } from "@kira/board/MachineWords"
import * as stylex from "@stylexjs/stylex"
import { Effect, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { changedNamed } from "./CodeNames.ts"
import { promptsNamed, promptsOf } from "./CodePrompts.ts"
import { SayOnMachine } from "./CodeRun.ts"
import { keptAs } from "./Drafts.ts"
import { enterWords, KeepEnter, ReadEnter, WhileRunning } from "./EnterKept.ts"
import { GetMe, ProjectGet } from "./Kira.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Composer } from "./ui/uicontext/components/Composer.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { Given } from "./WaitingMessages.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// What its owner says to the agent of a session on their machine, from under its terminal: the
// words are typed in there as they would type them. Typing in the terminal itself stays as it is.

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: space.sm, minWidth: 0 },
	enterLine: { display: "flex", alignItems: "center", gap: space.sm, paddingInline: space.sm },
	// a screen with no such keys has a button for each in the box
	keys: {
		display: { default: "inline", "@media (pointer: coarse)": "none" },
		color: color.muted,
		fontSize: font.sm,
	},
})

/** A picture picked in the composer, by its id there. */
const Held = Schema.Struct({ id: Schema.String, file: Schema.instanceOf(globalThis.File) })

const MachineComposerMessage = UiSchema.TaggedEnum({
	/** `files`: the pictures that go with it, by the composer's ids for them */
	Sent: {
		text: Schema.String,
		files: Schema.Array(Schema.String),
		request: Schema.String,
		how: Schema.optional(WhileRunning),
	},
	/** the pictures picked changed: `ids` is the list now, `added` the new ones */
	Attached: { ids: Schema.Array(Schema.String), added: Schema.Array(Held) },
	/** it was typed in, or Kira keeps it until it can be */
	Taken: { request: Schema.String },
	/** the person chose the other of steering and waiting for Enter */
	SwappedEnter: {},
	/** what Enter does, as this browser kept it, read as the box opens */
	ReadEnter: { enter: WhileRunning },
	ClickedStop: {},
	/** the letters after an "@" being typed; null once none are */
	Named: { query: Schema.NullOr(Schema.String) },
	NotTaken: { request: Schema.String, error: Schema.String },
})

/** What its page hears: a message was taken, so what waits is read again; its agent is to stop. */
export const MachineComposerEvents = UiSchema.TaggedEnum({ Taken: {}, RequestedStop: {} })

export const MachineComposer = Html.component({
	name: "MachineComposer",
	props: Schema.Struct({
		session: Schema.String,
		/** its machine, by name */
		machine: Schema.String,
		/** whether that machine is there: what is written while it is not is kept for its owner to send */
		up: Schema.Boolean,
		/** how its agent stands; null before its machine has said */
		stands: Schema.NullOr(Schema.Literals(["working", "waiting", "idle"])),
		/** the files its work changed, as its machine last said: what "@" offers */
		changed: Schema.Array(WorkFile),
		/** its project, whose saved prompts "/" offers; null for none */
		project: Schema.NullOr(Schema.String),
		/** the words of a message its owner took back, for the box to take in */
		given: Schema.NullOr(Given),
	}),
	model: Schema.Struct({
		sending: Schema.NullOr(Outcome),
		/** the pictures picked, until the message goes */
		held: Schema.Array(Held),
		/** what Enter does while its agent works: kept by this browser, for every session */
		enter: WhileRunning.pipe(Schema.withDecodingDefaultKey(Effect.succeed("steer" as const))),
		naming: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	}),
	message: MachineComposerMessage,
	// no message is on its way after Back or a reload, and the pictures picked are not kept
	restore: (model) => ({ ...model, sending: null, held: [] }),
	events: MachineComposerEvents,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		project: { query: ProjectGet, args: ({ props }) => promptsOf(props.project) },
	},
}).make({
	init: ($) =>
		$.set({ sending: null, held: [], enter: "steer", naming: null }).run(
			ReadEnter.make({}).pipe(Command.map((enter) => MachineComposerMessage.ReadEnter({ enter }))),
		),
	update: ($, message) =>
		MachineComposerMessage.match(message, {
			Sent: ({ text, files, request, how }) =>
				$.evolve({ sending: pending(request) }).run(
					SayOnMachine.make({
						id: $.props.session,
						text,
						files: files.flatMap((id) => $.model.held.find((held) => held.id === id)?.file ?? []),
						...(how === undefined ? {} : { how }),
					}).pipe(
						Command.match({
							onSuccess: () => MachineComposerMessage.Taken({ request }),
							onFailure: (error: string) => MachineComposerMessage.NotTaken({ request, error }),
						}),
					),
				),
			Attached: ({ ids, added }) =>
				$.evolve({ held: (held) => [...held, ...added].filter((one) => ids.includes(one.id)) }),
			Taken: ({ request }) =>
				$.evolve({ sending: accepted(request), held: [] }).emit(MachineComposerEvents.Taken()),
			ReadEnter: ({ enter }) => $.evolve({ enter }),
			SwappedEnter: () => {
				const enter = $.model.enter === "steer" ? "queue" : "steer"
				return $.evolve({ enter }).run(KeepEnter.make({ enter }).pipe(Command.asNoop))
			},
			ClickedStop: () => $.emit(MachineComposerEvents.RequestedStop()),
			Named: ({ query }) => $.evolve({ naming: query }),
			NotTaken: ({ request, error }) => $.evolve({ sending: refused(request, error) }),
		}),
	view: (h, model) => {
		const { session, machine, up, stands } = h.props
		// while its machine is away, how it last stood is not how it stands
		const works = up && stands === "working"
		const asks = up && stands === "waiting"
		return h.div.attrs(sx(styles.root)).children(
			Composer(h, {
				key: "composer",
				props: {
					label: "Message the agent",
					agentId: `code-composer:${session}`,
					given: h.props.given,
					...keptAs(h.queries.me, `code:${session}`),
					placeholder: !up
						? `${machine} is offline. Write a message to send when it is back…`
						: asks
							? "Answer in the terminal first…"
							: works
								? model.enter === "steer"
									? "Tell it something now…"
									: "Queue another message…"
								: "Tell the agent what to do next…",
					busy: works,
					running: works,
					whileRunning: model.enter,
					disabledReason: asks ? "Answer in the terminal first." : null,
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
								...(event.how === undefined ? {} : { how: event.how }),
							})
						: event._tag === "Attached"
							? MachineComposerMessage.Attached({
									ids: (event.files ?? []).map((file) => file.id),
									added: event.added ?? [],
								})
							: event._tag === "Named"
								? MachineComposerMessage.Named({ query: event.query })
								: event._tag === "RequestedStop"
									? MachineComposerMessage.ClickedStop()
									: undefined,
			}),
			works &&
				h.div
					.key("enter-line")
					.attrs(sx(styles.enterLine))
					.children(
						h.span.attrs(sx(styles.keys)).children(enterWords(model.enter).other),
						Button(h, { size: "sm", emphasis: "ghost" })
							.key("swap-enter")
							.on("click", MachineComposerMessage.SwappedEnter())
							.children(enterWords(model.enter).swap),
					),
		)
	},
})
