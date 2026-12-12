import { Command, Component, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Layer, Option, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { AsyncResult } from "effect/reactivity"
import {
	ageOf,
	CodeHarness,
	codeSessionsOf,
	CodeModels,
	HARNESSES,
	harnessLabel,
	MACHINE_HARNESSES,
	MachinesOnline,
	modelLabel,
	OpenCode,
	runnerLabel,
	StartCode,
} from "./Code.ts"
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

// Code home: asks what to build, in a project or on its own, where it runs and by which agent;
// under it, your latest sessions.

/** The choice that stands for running in the cloud. */
const CLOUD = "cloud"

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
	shared: { marginBlockStart: space.sm, paddingInline: space.sm, fontSize: font.meta },
})

const modelsOf = (result: AsyncResult.AsyncResult<ReadonlyArray<string>, unknown>) =>
	Option.getOrElse(AsyncResult.value(result), (): ReadonlyArray<string> => [])

/** The model a session starts on: the one picked, if the harness can run it, or the harness's first. */
const modelOf = (
	result: AsyncResult.AsyncResult<ReadonlyArray<string>, unknown>,
	picked: string | null,
) => {
	const models = modelsOf(result)
	return picked !== null && models.includes(picked) ? picked : (models[0] ?? null)
}

/** Where a session starts and what runs it, in a composer's tools: the project, then the agent and model. */
const pickers = <M>(
	h: Html.H<M>,
	options: {
		readonly projects: ReadonlyArray<{ readonly id: string; readonly title: string }>
		readonly project: string | null
		readonly harness: CodeHarness
		readonly models: ReadonlyArray<string>
		readonly model: string | null
		readonly picked: (choice: { readonly harness: string; readonly model: string }) => M
		readonly pickedProject: (project: string | null) => M
		/** The caller's own machines, and which are reachable now. */
		readonly machines: ReadonlyArray<{
			readonly id: string
			readonly name: string
			readonly online: boolean
		}>
		/** The machine to run on; null runs in the cloud. */
		readonly machine: string | null
		readonly pickedMachine: (machine: string | null) => M
	},
) =>
	h.span.attrs(sx(styles.tools)).children(
		// where it runs: the cloud, or one of the person's own machines, on their own sign-in there
		options.machines.length > 0 &&
			Menu(h, {
				key: "where",
				props: {
					label:
						options.machines.find((machine) => machine.id === options.machine)?.name ?? "Cloud",
					title: "Runs on",
					emphasis: "ghost",
					size: "sm",
					entries: [
						{
							_tag: "Radio",
							group: "where",
							label: "Runs on",
							value: options.machine ?? CLOUD,
							options: [
								{ value: CLOUD, label: "Cloud", description: "Kira's own agent" },
								...options.machines.map((machine) => ({
									value: machine.id,
									label: machine.name,
									description: machine.online
										? "Your machine, on the coding tools signed in there"
										: "Your machine · offline",
									...(machine.online ? {} : { disabled: true }),
								})),
							],
						},
					],
				},
				onEmit: only({
					RequestedPickRadio: ({ value }) => options.pickedMachine(value === CLOUD ? null : value),
				}),
			}),
		EnvironmentPicker(h, {
			key: "project",
			allowNone: true,
			value: options.project,
			// a project's sessions run in the cloud; its repository comes with environments
			environments: options.projects.map((p) => ({
				id: p.id,
				name: p.title,
				repo: p.title,
				location: "cloud" as const,
			})),
			onChange: options.pickedProject,
		}),
		AgentPicker(h, {
			key: "agent",
			// a machine runs the coding agents signed in there; it has no models to pick
			agents: (options.machine === null ? HARNESSES : MACHINE_HARNESSES).map((x) => ({
				id: x.id,
				name: x.label,
			})),
			// until the harness's models arrive, the button names the one asked for
			models:
				options.machine !== null
					? // the tool picks its own model there: the button names the tool
						[{ id: options.harness, name: harnessLabel(options.harness) }]
					: options.models.length === 0
						? // no model has arrived, or none can run it: the button still names the agent
							[{ id: "", name: harnessLabel(options.harness) }]
						: options.models.map((id) => ({ id, name: modelLabel(id) })),
			value: {
				harness: options.harness,
				model: options.machine === null ? (options.model ?? "") : options.harness,
				effort: "default",
				fast: false,
			},
			onChange: (choice) => options.picked(choice),
		}),
	)

const CodeHomeMessage = UiSchema.TaggedEnum({
	PickedProject: { project: Schema.NullOr(Schema.String) },
	PickedAgent: { harness: Schema.String, model: Schema.String },
	PickedMachine: { machine: Schema.NullOr(Schema.String) },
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

/** Where a session starts: what to build, in which project, by which agent. */
export const CodeHome = Html.component({
	name: "CodeHome",
	props: Schema.Struct({ project: Schema.NullOr(Schema.String) }),
	// the pickers' words: Kira's, from the shell
	reads: { locale: localeSource, now: nowSource },
	model: Schema.Struct({
		project: Schema.NullOr(Schema.String),
		harness: CodeHarness,
		/** the model picked; null takes the harness's first */
		model: Schema.NullOr(Schema.String),
		/** the machine to run on; null runs in the cloud */
		machine: Schema.NullOr(Schema.String),
		outcome: Schema.NullOr(Outcome),
	}),
	message: CodeHomeMessage,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		machines: { query: Machines, args: () => ({}) },
		online: { query: MachinesOnline, args: () => ({}) },
		models: { query: CodeModels, args: ({ model }) => ({ harness: model.harness }) },
		projects: { query: Projects, args: () => ({}) },
		sessions: { query: CodeSessions, args: () => ({}) },
	},
})
	.make({
		init: ($) => ({
			project: $.props.project,
			harness: "pi" as const,
			model: null,
			machine: null,
			outcome: null,
		}),
		update: ($, message) =>
			CodeHomeMessage.match(message, {
				PickedProject: ({ project }) => $.evolve({ project }),
				// another harness lists its own models: start on its first
				PickedAgent: ({ harness, model }) => {
					const next = HARNESSES.find((x) => x.id === harness)?.id
					if (next === undefined) {
						return $.model
					}
					return next === $.model.harness
						? $.evolve({ model })
						: $.evolve({ harness: next, model: null })
				},
				// a machine runs Claude Code or Codex; the cloud keeps whatever was picked
				PickedMachine: ({ machine }) =>
					$.evolve({
						machine,
						// a model is the cloud agent's to pick, and is asked for again there
						model: null,
						harness: machine !== null && $.model.harness === "pi" ? "claude-code" : $.model.harness,
					}),
				Sent: ({ text, request }) => {
					if ($.model.machine !== null && $.model.harness !== "pi") {
						return $.evolve({ outcome: pending(request) }).run(
							OpenCode.make({
								prompt: text,
								project: $.model.project,
								machine: $.model.machine,
								harness: $.model.harness,
							}).pipe(started),
						)
					}
					const model = modelOf($.queries.models, $.model.model)
					if (model === null) {
						return $.evolve({
							outcome: refused(
								request,
								`No model can run ${harnessLabel($.model.harness)} yet. Add a provider key in Checkfu.`,
							),
						})
					}
					return $.evolve({ outcome: pending(request) }).run(
						StartCode.make({
							prompt: text,
							project: $.model.project,
							harness: $.model.harness,
							model,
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
			const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))
			const online = Option.getOrElse(
				AsyncResult.value(h.queries.online),
				(): ReadonlyArray<string> => [],
			)
			// only your own machines run your sessions
			const mine = Option.getOrElse(AsyncResult.value(h.queries.machines), () => [])
				.filter((machine) => machine.owner === me?.email)
				.map((machine) => ({
					id: machine.id,
					name: machine.name,
					online: online.includes(machine.id),
				}))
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
				h.div.attrs(sx(styles.homeComposer)).children(
					Composer(h, {
						key: "start",
						props: {
							label: "Start a session",
							agentId: "code-start",
							placeholder: "Describe a task, a bug, or a question about the code…",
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
								models: modelsOf(h.queries.models),
								model: modelOf(h.queries.models, model.model),
								picked: (choice) => CodeHomeMessage.PickedAgent(choice),
								pickedProject: (project) => CodeHomeMessage.PickedProject({ project }),
								machines: mine,
								machine: model.machine,
								pickedMachine: (machine) => CodeHomeMessage.PickedMachine({ machine }),
							}),
						},
					}),
					// said before the first word is typed: a session is the team's to read
					h.p
						.attrs(sx(styles.note, styles.shared))
						.children(
							model.machine === null
								? "Everyone in this workspace can read a session, what you ask here included."
								: "Everyone in this workspace can read what you ask here and watch the terminal. Only you can type in it.",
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
	.pipe(
		Component.provide(StartCode.layer.pipe(Layer.provide(SecureRandom.layerWebCrypto))),
		Component.provide(OpenCode.layer.pipe(Layer.provide(SecureRandom.layerWebCrypto))),
	)
