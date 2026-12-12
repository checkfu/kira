import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Layer, Option, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { AsyncResult } from "effect/reactivity"
import { MachineHarness } from "@kira/board/CodeSessions"
import { harnessLabel, HARNESSES, StartCode } from "./Code.ts"
import { ConnectMachine } from "./CodeConnect.ts"
import { failureText, GetMe, liveProjectsOf, Machines, Projects } from "./Kira.ts"
import type { Failure } from "./kira/Client.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Composer } from "./ui/uicontext/components/Composer.ts"
import { AgentPicker } from "./ui/uicontext/components/AgentPicker.ts"
import { EnvironmentPicker } from "./ui/uicontext/components/EnvironmentPicker.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { font, color, space } from "./ui/uicontext/components/tokens.stylex.ts"

// Starting a session: what to ask, in which project, on which of your machines and with which
// coding tool there. A session runs on a machine of your own, on the tools signed in there:
// with none online there is nothing to type into, and this says how to connect one.

type Mine = { readonly id: string; readonly name: string; readonly online: boolean }

/** The machine a session starts on: the one picked while it is online, or your first online one. */
const machineOf = (mine: ReadonlyArray<Mine>, picked: string | null) =>
	mine.find((machine) => machine.online && machine.id === picked) ??
	mine.find((machine) => machine.online)

const styles = stylex.create({
	tools: { display: "inline-flex", alignItems: "center", gap: space.xs, minWidth: 0 },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	connect: { display: "flex", flexDirection: "column", gap: space.md },
	shared: { marginBlockStart: space.sm, paddingInline: space.sm, fontSize: font.meta },
	from: { marginBlockEnd: space.sm, paddingInline: space.sm },
	fromLink: { color: "inherit", textDecorationLine: "underline", textUnderlineOffset: 2 },
})

/** Where a session starts and what runs it, in a composer's tools: the machine, the project, the tool. */
const pickers = <M>(
	h: Html.H<M>,
	options: {
		readonly projects: ReadonlyArray<{ readonly id: string; readonly title: string }>
		readonly project: string | null
		readonly harness: MachineHarness
		readonly picked: (choice: { readonly harness: string }) => M
		readonly pickedProject: (project: string | null) => M
		/** The caller's own machines, and which are reachable now. */
		readonly machines: ReadonlyArray<Mine>
		/** The machine to run on. */
		readonly machine: Mine
		readonly pickedMachine: (machine: string) => M
	},
) =>
	h.span.attrs(sx(styles.tools)).children(
		Menu(h, {
			key: "where",
			props: {
				label: options.machine.name,
				title: "Runs on",
				emphasis: "ghost",
				size: "sm",
				entries: [
					{
						_tag: "Radio",
						group: "where",
						label: "Runs on",
						value: options.machine.id,
						options: options.machines.map((machine) => ({
							value: machine.id,
							label: machine.name,
							description: machine.online
								? "Your machine, on the coding tools signed in there"
								: "Your machine · offline",
							...(machine.online ? {} : { disabled: true }),
						})),
					},
				],
			},
			onEmit: only({
				RequestedPickRadio: ({ value }) => options.pickedMachine(value),
			}),
		}),
		EnvironmentPicker(h, {
			key: "project",
			allowNone: true,
			value: options.project,
			// the project a session is filed under: it runs on the machine picked, like any other
			environments: options.projects.map((p) => ({
				id: p.id,
				name: p.title,
				repo: p.title,
				location: "device" as const,
				device: options.machine.id,
			})),
			devices: [options.machine],
			onChange: options.pickedProject,
		}),
		AgentPicker(h, {
			key: "agent",
			agents: HARNESSES.map((x) => ({ id: x.id, name: x.label })),
			// the tool picks its own model on the machine: the button names the tool
			models: [{ id: options.harness, name: harnessLabel(options.harness) }],
			value: { harness: options.harness, model: options.harness, effort: "default", fast: false },
			onChange: (choice) => options.picked(choice),
		}),
	)

/** A message a session starts from: its words, and who wrote it and where, as a thread says it. */
export const StartFrom = Schema.Struct({
	id: Schema.String,
	body: Schema.String,
	/** "Bea in # general" */
	words: Schema.String,
	/** where the message is, for a link back to it */
	path: Schema.NullOr(Schema.String),
})
export type StartFrom = typeof StartFrom.Type

const StartSessionMessage = UiSchema.TaggedEnum({
	PickedProject: { project: Schema.NullOr(Schema.String) },
	PickedAgent: { harness: Schema.String },
	PickedMachine: { machine: Schema.String },
	Sent: { text: Schema.String, request: Schema.String },
	Answered: { id: Schema.NullOr(Schema.String), error: Schema.NullOr(Schema.String) },
})

/** What a start tells the page it is on. */
export const StartSessionEvents = UiSchema.TaggedEnum({
	/** The project was picked; the page holds it, since its other words follow it. */
	PickedProject: { project: Schema.NullOr(Schema.String) },
	/** The board holds the session: its id. */
	Started: { id: Schema.String },
})

/** How a start ended, as this hears it. */
const answered = Command.match({
	onSuccess: ({ id }: { readonly id: string }) => StartSessionMessage.Answered({ id, error: null }),
	onFailure: (failure: typeof Failure.Type) =>
		StartSessionMessage.Answered({ id: null, error: failureText(failure) }),
})

/** Your own machines, and which are reachable now. Only they run your sessions. */
const mineOf = (queries: {
	readonly me: AsyncResult.AsyncResult<{ readonly email: string }, unknown>
	readonly machines: AsyncResult.AsyncResult<
		ReadonlyArray<Mine & { readonly owner: string }>,
		unknown
	>
}): ReadonlyArray<Mine> => {
	const me = Option.getOrUndefined(AsyncResult.value(queries.me))
	return Option.getOrElse(AsyncResult.value(queries.machines), () => [])
		.filter((machine) => machine.owner === me?.email)
		.map(({ id, name, online }) => ({ id, name, online }))
}

/** The composer a session starts from, or how to connect a machine when none of yours is online. */
export const StartSession = Html.component({
	name: "StartSession",
	props: Schema.Struct({
		/** The project the session is filed under; the page's to hold. */
		project: Schema.NullOr(Schema.String),
		/** The message it starts from, when it does: its words are what is asked first. */
		from: Schema.NullOr(StartFrom),
	}),
	// the pickers' words: Kira's, from the shell
	reads: { locale: localeSource },
	model: Schema.Struct({
		harness: MachineHarness,
		/** the machine picked; null takes your first online one */
		machine: Schema.NullOr(Schema.String),
		outcome: Schema.NullOr(Outcome),
	}),
	message: StartSessionMessage,
	events: StartSessionEvents,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		machines: { query: Machines, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
	},
})
	.make({
		init: () => ({ harness: "claude-code" as const, machine: null, outcome: null }),
		update: ($, message) =>
			StartSessionMessage.match(message, {
				PickedProject: ({ project }) =>
					$.set($.model).emit(StartSessionEvents.PickedProject({ project })),
				PickedAgent: ({ harness }) =>
					Schema.is(MachineHarness)(harness) ? $.evolve({ harness }) : $.model,
				PickedMachine: ({ machine }) => $.evolve({ machine }),
				Sent: ({ text, request }) => {
					const machine = machineOf(mineOf($.queries), $.model.machine)
					if (machine === undefined) {
						return $.evolve({
							outcome: refused(request, "None of your machines is online to run this."),
						})
					}
					return $.evolve({ outcome: pending(request) }).run(
						StartCode.make({
							prompt: text,
							project: $.props.project,
							machine: machine.id,
							harness: $.model.harness,
							askedIn: $.props.from?.id ?? null,
						}).pipe(answered),
					)
				},
				Answered: ({ id, error }) => {
					const request = $.model.outcome?.request ?? ""
					return id === null
						? $.evolve({ outcome: refused(request, error ?? "Couldn't start the session.") })
						: $.evolve({ outcome: accepted(request) }).emit(StartSessionEvents.Started({ id }))
				},
			}),
		view: (h, model) => {
			const mine = mineOf(h.queries)
			const machine = machineOf(mine, model.machine)
			// until your machines are read there is nothing to offer or to ask for
			if (!AsyncResult.isSuccess(h.queries.machines) || !AsyncResult.isSuccess(h.queries.me)) {
				return h.div
			}
			if (machine === undefined) {
				return h.div
					.attrs(sx(styles.connect))
					.children(
						h.p
							.attrs({ role: "status", ...sx(styles.note) })
							.children(
								mine.length === 0
									? "A session runs on a computer of your own, on the coding tools signed in there. Connect one to start."
									: `${mine.length === 1 ? `${mine[0]?.name ?? "Your machine"} is` : "Your machines are"} offline. Run the Kira connector there to start a session, or connect another computer.`,
							),
						ConnectMachine(h, { key: "connect", props: {} }),
					)
			}
			const from = h.props.from
			return h.div.children(
				// where its first words came from, with the way back
				from !== null &&
					h.p
						.attrs(sx(styles.note, styles.from))
						.children(
							"From ",
							from.path === null
								? from.words
								: h.a.attrs({ href: from.path, ...sx(styles.fromLink) }).children(from.words),
							". The session will show under that message.",
						),
				Composer(h, {
					key: "start",
					props: {
						label: "Start a session",
						agentId: "code-start",
						placeholder: "Describe an issue, a bug, or a question about the code…",
						outcome: model.outcome,
						hints: false,
						// read once as it mounts: the message's words, for the person to change before sending
						...(from === null ? {} : { initialDraft: from.body }),
					},
					onEmit: (event) =>
						event._tag === "Sent" && event.text.trim() !== ""
							? StartSessionMessage.Sent({
									text: event.text,
									// one start is in flight at a time, so one name tells it from none
									request: event.request ?? "start",
								})
							: undefined,
					slots: {
						tools: pickers(h, {
							projects: liveProjectsOf(h.queries.projects),
							project: h.props.project,
							harness: model.harness,
							picked: (choice) => StartSessionMessage.PickedAgent(choice),
							pickedProject: (project) => StartSessionMessage.PickedProject({ project }),
							machines: mine,
							machine,
							pickedMachine: (id) => StartSessionMessage.PickedMachine({ machine: id }),
						}),
					},
				}),
				// said before the first word is typed: a session is the team's to read
				h.p
					.attrs(sx(styles.note, styles.shared))
					.children(
						"Everyone in this workspace can read what you ask here and watch the terminal. Only you can type in it.",
					),
			)
		},
	})
	// its ids come from the browser's crypto, which the app's own layer keeps to itself
	.pipe(Component.provide(StartCode.layer.pipe(Layer.provide(SecureRandom.layerWebCrypto))))
