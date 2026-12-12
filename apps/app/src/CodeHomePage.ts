import { Command, Component, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Layer, Option, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { AsyncResult } from "effect/reactivity"
import {
	ageOf,
	codeSessionsOf,
	harnessLabel,
	MACHINE_HARNESSES,
	MachinesOnline,
	OpenCode,
	runnerLabel,
} from "./Code.ts"
import { ConnectMachine } from "./CodeConnect.ts"
import { CodeSessions, failureText, GetMe, liveProjectsOf, Machines, Projects } from "./Kira.ts"
import type { Failure } from "./kira/Client.ts"
import { AppRoute, codeSessionHref } from "./routes.ts"
import { DISPLAY, statusOf } from "./CodeSidebar.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { WorkspaceList } from "./ui/uicontext/components/WorkspaceList.ts"
import { Composer } from "./ui/uicontext/components/Composer.ts"
import { AgentPicker } from "./ui/uicontext/components/AgentPicker.ts"
import { EnvironmentPicker } from "./ui/uicontext/components/EnvironmentPicker.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { nowOf, nowSource } from "./Now.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// Code home: asks what to build, in a project or on its own, on which of your machines and with
// which coding tool there; under it, your latest sessions. A session runs on a machine of your
// own, on the tools signed in there: with none online, home says how to connect one.

/** The coding tools a machine runs. */
const Tool = Schema.Literals(["claude-code", "codex"])

type Mine = { readonly id: string; readonly name: string; readonly online: boolean }

/** The machine a session starts on: the one picked while it is online, or your first online one. */
const machineOf = (mine: ReadonlyArray<Mine>, picked: string | null) =>
	mine.find((machine) => machine.online && machine.id === picked) ??
	mine.find((machine) => machine.online)

const styles = stylex.create({
	home: {
		display: "flex",
		flexDirection: "column",
		alignItems: "center",
		justifyContent: "center",
		gap: space.xl,
		height: "100%",
		paddingInline: space.xl,
		paddingBlockEnd: "12vh",
	},
	headline: {
		margin: 0,
		fontSize: font.xl,
		fontWeight: 600,
		color: color.fg,
		letterSpacing: "-0.01em",
	},
	homeComposer: { width: "100%", maxInlineSize: 720 },
	recent: { maxBlockSize: "40vh", overflow: "auto" },
	tools: { display: "inline-flex", alignItems: "center", gap: space.xs, minWidth: 0 },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	connect: { display: "flex", flexDirection: "column", gap: space.md },
	shared: { marginBlockStart: space.sm, paddingInline: space.sm, fontSize: font.meta },
})

/** Where a session starts and what runs it, in a composer's tools: the machine, the project, the tool. */
const pickers = <M>(
	h: Html.H<M>,
	options: {
		readonly projects: ReadonlyArray<{ readonly id: string; readonly title: string }>
		readonly project: string | null
		readonly harness: typeof Tool.Type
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
			agents: MACHINE_HARNESSES.map((x) => ({ id: x.id, name: x.label })),
			// the tool picks its own model on the machine: the button names the tool
			models: [{ id: options.harness, name: harnessLabel(options.harness) }],
			value: { harness: options.harness, model: options.harness, effort: "default", fast: false },
			onChange: (choice) => options.picked(choice),
		}),
	)

const CodeHomeMessage = UiSchema.TaggedEnum({
	PickedProject: { project: Schema.NullOr(Schema.String) },
	PickedAgent: { harness: Schema.String },
	PickedMachine: { machine: Schema.String },
	Sent: { text: Schema.String, request: Schema.String },
	CodeStarted: { id: Schema.NullOr(Schema.String), error: Schema.NullOr(Schema.String) },
	RequestedOpen: { href: Schema.String },
	Navigated: {},
})

/** How a start ended, as the home page hears it. */
const started = Command.match({
	onSuccess: ({ id }: { readonly id: string }) => CodeHomeMessage.CodeStarted({ id, error: null }),
	onFailure: (failure: typeof Failure.Type) =>
		CodeHomeMessage.CodeStarted({ id: null, error: failureText(failure) }),
})

/** How many of your latest sessions home lists under the composer. */
const RECENT = 6

/** Your own machines, and which are reachable now. Only they run your sessions. */
const mineOf = (queries: {
	readonly me: AsyncResult.AsyncResult<{ readonly email: string }, unknown>
	readonly machines: AsyncResult.AsyncResult<
		ReadonlyArray<{ readonly id: string; readonly name: string; readonly owner: string }>,
		unknown
	>
	readonly online: AsyncResult.AsyncResult<ReadonlyArray<string>, unknown>
}): ReadonlyArray<Mine> => {
	const me = Option.getOrUndefined(AsyncResult.value(queries.me))
	const online = Option.getOrElse(
		AsyncResult.value(queries.online),
		(): ReadonlyArray<string> => [],
	)
	return Option.getOrElse(AsyncResult.value(queries.machines), () => [])
		.filter((machine) => machine.owner === me?.email)
		.map((machine) => ({
			id: machine.id,
			name: machine.name,
			online: online.includes(machine.id),
		}))
}

/** Where a session starts: what to build, in which project, on which machine, with which tool. */
export const CodeHome = Html.component({
	name: "CodeHome",
	props: Schema.Struct({ project: Schema.NullOr(Schema.String) }),
	// the pickers' words: Kira's, from the shell
	reads: { locale: localeSource, now: nowSource },
	model: Schema.Struct({
		project: Schema.NullOr(Schema.String),
		harness: Tool,
		/** the machine picked; null takes your first online one */
		machine: Schema.NullOr(Schema.String),
		outcome: Schema.NullOr(Outcome),
	}),
	message: CodeHomeMessage,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		machines: { query: Machines, args: () => ({}) },
		online: { query: MachinesOnline, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
		sessions: { query: CodeSessions, args: () => ({}) },
	},
})
	.make({
		init: ($) => ({
			project: $.props.project,
			harness: "claude-code" as const,
			machine: null,
			outcome: null,
		}),
		update: ($, message) =>
			CodeHomeMessage.match(message, {
				PickedProject: ({ project }) => $.evolve({ project }),
				PickedAgent: ({ harness }) => (Schema.is(Tool)(harness) ? $.evolve({ harness }) : $.model),
				PickedMachine: ({ machine }) => $.evolve({ machine }),
				Sent: ({ text, request }) => {
					const machine = machineOf(mineOf($.queries), $.model.machine)
					if (machine === undefined) {
						return $.evolve({
							outcome: refused(request, "None of your machines is online to run this."),
						})
					}
					return $.evolve({ outcome: pending(request) }).run(
						OpenCode.make({
							prompt: text,
							project: $.model.project,
							machine: machine.id,
							harness: $.model.harness,
						}).pipe(started),
					)
				},
				CodeStarted: ({ id, error }) => {
					const request = $.model.outcome?.request ?? ""
					if (id === null) {
						return $.evolve({ outcome: refused(request, error ?? "Couldn't start the session.") })
					}
					return $.evolve({ outcome: accepted(request) }).run(
						Router.push(AppRoute, AppRoute.CodeSession({ params: { id } })).pipe(
							Command.as(CodeHomeMessage.Navigated()),
						),
					)
				},
				RequestedOpen: ({ href }) => {
					const id = /^\/code\/([^/]+)$/u.exec(href)?.[1]
					return id === undefined
						? $.model
						: $.run(
								Router.push(AppRoute, AppRoute.CodeSession({ params: { id } })).pipe(
									Command.as(CodeHomeMessage.Navigated()),
								),
							)
				},
				Navigated: () => $.model,
			}),
		head: () => [Head.title("Code")],
		view: (h, model) => {
			const projects = liveProjectsOf(h.queries.projects)
			const project = projects.find((p) => p.id === model.project)
			const now = nowOf(h)
			const mine = mineOf(h.queries)
			const machine = machineOf(mine, model.machine)
			// until your machines are read there is nothing to offer or to ask for
			const read = AsyncResult.isSuccess(h.queries.machines) && AsyncResult.isSuccess(h.queries.me)
			// your latest sessions, in this project when one is picked
			const recent = codeSessionsOf(h.queries.sessions)
				.filter((s) => !s.archived && (model.project === null || s.project === model.project))
				.slice(0, RECENT)
				.map((s) => ({
					id: s.id,
					title: s.title || "Session",
					branch: runnerLabel(s),
					href: codeSessionHref(s.id),
					...statusOf(s),
					age: ageOf(s.updatedAt, now),
				}))
			return h.div.attrs(sx(styles.home)).children(
				h.h1
					.attrs(sx(styles.headline))
					.children(
						project === undefined
							? "What should we build?"
							: `What should we build in ${project.title}?`,
					),
				read &&
					machine === undefined &&
					h.div
						.attrs(sx(styles.homeComposer, styles.connect))
						.children(
							h.p
								.attrs({ role: "status", ...sx(styles.note) })
								.children(
									mine.length === 0
										? "A session runs on a computer of your own, on the coding tools signed in there. Connect one to start."
										: `${mine.length === 1 ? `${mine[0]?.name ?? "Your machine"} is` : "Your machines are"} offline. Run the Kira connector there to start a session, or connect another computer.`,
								),
							ConnectMachine(h, { key: "connect", props: {} }),
						),
				machine !== undefined &&
					h.div.attrs(sx(styles.homeComposer)).children(
						Composer(h, {
							key: "start",
							props: {
								label: "Start a session",
								agentId: "code-start",
								placeholder: "Describe an issue, a bug, or a question about the code…",
								outcome: model.outcome,
								hints: false,
							},
							onEmit: (event) =>
								event._tag === "Sent" && event.text.trim() !== ""
									? CodeHomeMessage.Sent({
											text: event.text,
											// one start is in flight at a time, so one name tells it from none
											request: event.request ?? "start",
										})
									: undefined,
							slots: {
								tools: pickers(h, {
									projects,
									project: model.project,
									harness: model.harness,
									picked: (choice) => CodeHomeMessage.PickedAgent(choice),
									pickedProject: (project) => CodeHomeMessage.PickedProject({ project }),
									machines: mine,
									machine,
									pickedMachine: (id) => CodeHomeMessage.PickedMachine({ machine: id }),
								}),
							},
						}),
						// said before the first word is typed: a session is the team's to read
						h.p
							.attrs(sx(styles.note, styles.shared))
							.children(
								"Everyone in this workspace can read what you ask here and watch the terminal. Only you can type in it.",
							),
					),
				recent.length > 0 &&
					h.div.attrs(sx(styles.homeComposer, styles.recent)).children(
						WorkspaceList(h, {
							key: "recent",
							props: {
								label: "Recent sessions",
								groups: [
									{
										id: "recent",
										name: "Recent",
										workspaces: recent,
										collapsed: false,
										readOnly: true,
									},
								],
								display: DISPLAY,
								agentId: "code-recent",
							},
							onEmit: only({
								RequestedOpen: ({ href }) => CodeHomeMessage.RequestedOpen({ href }),
							}),
						}),
					),
			)
		},
	})
	// its ids come from the browser's crypto, which the app's own layer keeps to itself
	.pipe(Component.provide(OpenCode.layer.pipe(Layer.provide(SecureRandom.layerWebCrypto))))
