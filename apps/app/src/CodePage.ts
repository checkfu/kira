import type { CodeSession as SessionRecord } from "@kira/board/CodeSessions"
import { Command, Component, Head, Router, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Layer, Option, Schema, Stream } from "effect"
import { SecureRandom } from "effect/crypto"
import { AsyncResult } from "effect/reactivity"
import {
	ageOf,
	CodeEvent,
	CodeFeed,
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
	failureWords,
	isWorking,
	RetryCode,
	runStateOf,
	SendCode,
	StartCode,
	turnsOf,
} from "./Code.ts"
import type { Turn } from "./Code.ts"
import {
	CodeGet,
	CodeSessions,
	failureText,
	GetMe,
	liveProjectsOf,
	Machines,
	Projects,
} from "./Kira.ts"
import type { Failure } from "./kira/Client.ts"
import { AppRoute, codeSessionHref, projectHref } from "./routes.ts"
import { CodeTerminalPage } from "./CodeTerminalPage.ts"
import { DISPLAY, statusOf } from "./CodeSidebar.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { WorkspaceList } from "./ui/uicontext/components/WorkspaceList.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Composer } from "./ui/uicontext/components/Composer.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { ConversationViewport } from "./ui/uicontext/components/ConversationViewport.ts"
import { AgentPicker } from "./ui/uicontext/components/AgentPicker.ts"
import { EnvironmentPicker } from "./ui/uicontext/components/EnvironmentPicker.ts"
import { Menu } from "./ui/uicontext/components/Menu.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { Prose } from "./ui/uicontext/components/Prose.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { ToolCallGroup } from "./ui/uicontext/components/ToolCallGroup.ts"
import { TurnFooter } from "./ui/uicontext/components/TurnFooter.ts"
import { color, corner, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// Code: a coding agent you talk to. The home asks what to build, in a project or on its own; a
// session shows each message you sent and what the agent did with it, live, with a composer under it.

/** The choice that stands for running in the cloud. */
const CLOUD = "cloud"

/** How long a start may take before the screen offers to try again. */
const STALLED_AFTER = 45_000

/** The session the page shows, once it has been read. */
const sessionOf = (detail: AsyncResult.AsyncResult<{ readonly session: SessionRecord }, unknown>) =>
	Option.getOrUndefined(Option.map(AsyncResult.value(detail), ({ session }) => session))

/** The session whose feed to follow: one read, and run in the cloud. */
const feedOf = (id: string, session: SessionRecord | undefined) =>
	session === undefined || session.machine !== null ? null : id

const spin = stylex.keyframes({ to: { transform: "rotate(360deg)" } })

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
	session: {
		display: "grid",
		gridTemplateRows: "auto minmax(0, 1fr) auto",
		height: "100%",
		minHeight: 0,
	},
	header: {
		display: "flex",
		alignItems: "center",
		gap: space.md,
		height: 44,
		paddingInline: space.xl,
		borderBlockEndWidth: 1,
		borderBlockEndStyle: "solid",
		borderBlockEndColor: color.line,
		minWidth: 0,
	},
	title: {
		margin: 0,
		fontSize: font.sm,
		fontWeight: 500,
		color: color.fg,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		minWidth: 0,
	},
	chip: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.xs,
		flexShrink: 0,
		paddingInline: space.sm,
		height: 22,
		borderRadius: corner.tag,
		fontSize: font.meta,
		color: color.muted,
		backgroundColor: color.raised,
		textDecoration: "none",
	},
	grow: { flexGrow: 1 },
	byline: { flexShrink: 0, fontSize: font.meta, color: color.muted, whiteSpace: "nowrap" },
	person: { color: color.fg, fontWeight: 500 },
	viewport: { minHeight: 0, display: "flex", flexDirection: "column" },
	transcript: {
		display: "flex",
		flexDirection: "column",
		gap: space.xxl,
		maxInlineSize: 760,
		marginInline: "auto",
		inlineSize: "100%",
		paddingInline: space.xl,
		paddingBlock: space.xxl,
		boxSizing: "border-box",
	},
	turn: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	prompt: {
		alignSelf: "flex-end",
		maxInlineSize: "min(85%, 560px)",
		paddingInline: space.lg,
		paddingBlock: space.md,
		borderRadius: corner.card,
		backgroundColor: color.raised,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		fontSize: font.base,
		lineHeight: 1.5,
		color: color.fg,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	text: { fontSize: font.base, lineHeight: 1.6, color: color.fg, minWidth: 0 },
	dock: {
		maxInlineSize: 760,
		marginInline: "auto",
		inlineSize: "100%",
		paddingInline: space.xl,
		paddingBlockEnd: space.lg,
		boxSizing: "border-box",
	},
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	shared: { marginBlockStart: space.sm, paddingInline: space.sm, fontSize: font.meta },
	starting: {
		display: "flex",
		alignItems: "center",
		gap: space.sm,
		margin: 0,
		fontSize: font.sm,
		color: color.muted,
	},
	spinner: {
		inlineSize: "0.9em",
		blockSize: "0.9em",
		borderRadius: "50%",
		borderWidth: 1.5,
		borderStyle: "solid",
		borderColor: color.line,
		borderTopColor: color.muted,
		animationName: spin,
		animationDuration: "800ms",
		animationTimingFunction: "linear",
		animationIterationCount: "infinite",
	},
	error: { margin: 0, fontSize: font.sm, color: color.danger },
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
				options.machine === null
					? options.models.map((id) => ({ id, name: modelLabel(id) }))
					: // the tool picks its own model there: the button names the tool
						[{ id: options.harness, name: harnessLabel(options.harness) }],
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
	reads: { locale: localeSource },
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
			const now = Date.now()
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
										request: event.request ?? crypto.randomUUID(),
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

const CodeSessionMessage = UiSchema.TaggedEnum({
	GotEvent: { event: CodeEvent },
	GotPreview: { id: Schema.String, text: Schema.String },
	LostFeed: { reason: Schema.String },
	SentMessage: { text: Schema.String },
	RequestedStop: {},
	CodeSent: { error: Schema.NullOr(Schema.String) },
	ClickedRetry: {},
	Ticked: { now: Schema.Finite },
	CodeRetried: { error: Schema.NullOr(Schema.String) },
})

/** How a message or a stop ended, as the session page hears it. */
const sent = Command.match({
	onSuccess: () => CodeSessionMessage.CodeSent({ error: null }),
	onFailure: (error: string) => CodeSessionMessage.CodeSent({ error }),
})

/** One session: what you asked and what the agent did, live, and a composer to keep going. */
export const CodeSession = Html.component({
	name: "CodeSession",
	// the pieces' words: Kira's, from the shell
	reads: { locale: localeSource },
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		events: Schema.Array(CodeEvent),
		preview: Schema.NullOr(Schema.Struct({ id: Schema.String, text: Schema.String })),
		lost: Schema.NullOr(Schema.String),
		error: Schema.NullOr(Schema.String),
		latest: Schema.String,
		/** a retry is on its way; the failure stays on the card until a run attaches */
		retrying: Schema.Boolean,
		/** the time, kept fresh while a run starts, to tell a slow start from a lost one */
		now: Schema.Finite,
	}),
	message: CodeSessionMessage,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		detail: { query: CodeGet, args: ({ props }) => ({ id: props.id }) },
		projects: { query: Projects, args: () => ({}) },
	},
})
	.make({
		init: () => ({
			events: [],
			preview: null,
			lost: null,
			error: null,
			latest: "",
			retrying: false,
			now: Date.now(),
		}),
		subscriptions: ($) => [
			Subscription.make("code-clock", $.props.id, () =>
				Stream.tick("15 seconds").pipe(
					Stream.map(() => CodeSessionMessage.Ticked({ now: Date.now() })),
				),
			),
			// a session on a machine has no feed: its terminal is its own line. Until the session
			// is read nobody knows which it is, so the feed waits for it.
			Subscription.make("code-feed", feedOf($.props.id, sessionOf($.queries.detail)), (follow) =>
				follow === null
					? Stream.empty
					: Stream.unwrap(
							Effect.map(Effect.service(CodeFeed), (feed) =>
								feed.follow(follow).pipe(
									Stream.map((item) =>
										item._tag === "Event"
											? CodeSessionMessage.GotEvent({ event: item.event })
											: item._tag === "Preview"
												? CodeSessionMessage.GotPreview({ id: item.id, text: item.text })
												: CodeSessionMessage.LostFeed({
														reason: "Lost the connection to this session. Reload to try again.",
													}),
									),
								),
							),
						),
			),
		],
		update: ($, message) =>
			CodeSessionMessage.match(message, {
				GotEvent: ({ event }) =>
					$.model.events.some((e) => e.seq === event.seq)
						? $.model
						: $.evolve({
								events: (events) => [...events, event],
								preview: (preview) => (preview?.id === event.id ? null : preview),
								lost: null,
							}),
				GotPreview: ({ id, text }) => $.evolve({ preview: { id, text } }),
				LostFeed: ({ reason }) => $.evolve({ lost: reason }),
				SentMessage: ({ text }) =>
					$.evolve({ error: null, latest: crypto.randomUUID() }).run(
						SendCode.make({ id: $.props.id, text }).pipe(sent),
					),
				RequestedStop: () =>
					$.evolve({ error: null }).run(SendCode.make({ id: $.props.id, text: null }).pipe(sent)),
				CodeSent: ({ error }) => $.evolve({ error }),
				ClickedRetry: () =>
					$.evolve({ error: null, retrying: true, now: Date.now() }).run(
						RetryCode.make({ id: $.props.id }).pipe(
							Command.match({
								onSuccess: () => CodeSessionMessage.CodeRetried({ error: null }),
								onFailure: (failure: typeof Failure.Type) =>
									CodeSessionMessage.CodeRetried({ error: failureText(failure) }),
							}),
						),
					),
				CodeRetried: ({ error }) => $.evolve({ error, retrying: error === null, now: Date.now() }),
				Ticked: ({ now }) => $.evolve({ now }),
			}),
		head: ($) => {
			const card = sessionOf($.queries.detail)
			const title = card === undefined ? "Code" : card.title
			return [Head.title(title === "" ? "Code" : title)]
		},
		view: (h, model) => {
			const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))
			const card = sessionOf(h.queries.detail)
			// a session on a person's machine is its terminal, not a conversation
			if (card !== undefined && card.machine !== null) {
				return CodeTerminalPage(h, { key: `terminal:${card.id}`, props: { id: card.id } })
			}
			const project =
				card?.project === null || card === undefined
					? undefined
					: liveProjectsOf(h.queries.projects).find((p) => p.id === card.project)
			const turns = turnsOf(model.events, model.preview)
			const run = card === undefined ? "running" : runStateOf(card)
			const starting = run === "starting" || (run === "failed" && model.retrying)
			// a start the server lost (it restarted mid-way) never reports: after a while, offer to try again
			const stalled =
				!model.retrying &&
				run === "starting" &&
				card !== undefined &&
				model.now - card.updatedAt > STALLED_AFTER
			const working = isWorking(turns) || starting
			const prompt = card?.prompt ?? ""
			const label = card === undefined ? "" : runnerLabel(card)
			// the person first, then "via" and the agent, muted (AgentActionsShowTheirPerson)
			const person =
				card === undefined ? "" : card.owner === me?.email ? me.name : card.owner.split("@")[0]
			const state = working ? "working" : run === "failed" ? "didn't start" : "ready for you"
			return h.div.attrs(sx(styles.session)).children(
				h.header
					.attrs(sx(styles.header))
					.children(
						h.h1.attrs(sx(styles.title)).children(card === undefined ? "Session" : card.title),
						project !== undefined &&
							h.a
								.attrs({ href: projectHref(project.id), ...sx(styles.chip) })
								.children(FrameIcon(h, "target", 12), project.title),
						h.span.attrs(sx(styles.grow)),
						card !== undefined &&
							h.span
								.attrs(sx(styles.byline))
								.children(
									h.span.attrs(sx(styles.person)).children(person),
									` via ${harnessLabel(card.harness)}, ${state}`,
								),
						label !== "" && h.span.attrs(sx(styles.chip)).children(FrameIcon(h, "bot", 12), label),
					),
				h.div.attrs(sx(styles.viewport)).children(
					ConversationViewport(h, {
						key: h.props.id,
						props: {
							label: "Conversation with the agent",
							...(model.latest === "" ? {} : { latest: model.latest }),
						},
						slots: {
							content: h.div.attrs(sx(styles.transcript)).children(
								turns.length === 0 &&
									prompt !== "" &&
									h.article
										.attrs({ "aria-label": "Your prompt", ...sx(styles.turn) })
										.children(h.div.attrs(sx(styles.prompt)).children(prompt)),
								turns.length === 0 &&
									stalled &&
									InlineNotice(h, {
										tone: "warning",
										text: "This is taking longer than it should.",
										action: Button(h, { size: "sm" })
											.on("click", CodeSessionMessage.ClickedRetry())
											.children("Try again"),
									}),
								turns.length === 0 &&
									(starting || (run === "running" && prompt !== "" && model.lost === null)) &&
									!stalled &&
									h.p
										.attrs({ role: "status", ...sx(styles.starting) })
										.children(h.span.attrs(sx(styles.spinner)), "Starting the agent…"),
								turns.length === 0 &&
									run === "failed" &&
									!model.retrying &&
									card !== undefined &&
									card.failure !== null &&
									InlineNotice(h, {
										tone: "danger",
										text: failureWords(card.failure),
										...(card.prompt === null
											? {}
											: {
													action: Button(h, { size: "sm" })
														.on("click", CodeSessionMessage.ClickedRetry())
														.children("Try again"),
												}),
									}),
								turns.length === 0 &&
									run === "running" &&
									(prompt === "" || model.lost !== null) &&
									h.p.attrs(sx(styles.note)).children(model.lost ?? "Loading the session…"),
								turns.map((turn, index) =>
									turnView(h, h.props.id, turn, label, index === turns.length - 1),
								),
								model.lost !== null &&
									turns.length > 0 &&
									h.p.attrs(sx(styles.error)).children(model.lost),
							),
						},
					}),
				),
				h.div.attrs(sx(styles.dock)).children(
					model.error !== null && h.p.attrs(sx(styles.error)).children(model.error),
					Composer(h, {
						key: h.props.id,
						props: {
							label: "Message the agent",
							agentId: `code-composer:${h.props.id}`,
							placeholder: starting
								? "The agent is starting…"
								: working
									? "Queue another message…"
									: "Tell the agent what to do next…",
							busy: working,
							running: working,
							disabledReason:
								card?.archived === true
									? "This session is archived."
									: run !== "running"
										? "Wait for the agent to start."
										: null,
							hints: false,
						},
						onEmit: (event) =>
							event._tag === "Sent"
								? CodeSessionMessage.SentMessage({ text: event.text })
								: event._tag === "RequestedStop"
									? CodeSessionMessage.RequestedStop()
									: undefined,
					}),
				),
			)
		},
	})
	.pipe(
		Component.provide(SendCode.layer),
		Component.provide(RetryCode.layer),
		Component.provide(CodeFeed.layer),
	)

const turnView = <M>(h: Html.H<M>, session: string, turn: Turn, model: string, last: boolean) => {
	const answer = [...turn.items].reverse().find((item) => item._tag === "Text")
	const elapsed = Date.parse(turn.endedAt ?? turn.lastAt) - Date.parse(turn.startedAt)
	return h.article
		.key(turn.id)
		.attrs({ "aria-label": `Turn: ${turn.prompt.split("\n")[0] ?? ""}`, ...sx(styles.turn) })
		.children(
			h.div.attrs(sx(styles.prompt)).children(turn.prompt),
			turn.items.map((item) =>
				item._tag === "Text"
					? h.div.key(item.id).attrs(sx(styles.text)).children(Prose(h, item.body))
					: ToolCallGroup(h, {
							key: `${turn.id}:${item.id}`,
							props: {
								id: `${session}:${turn.id}:${item.id}`,
								calls: item.calls,
								agentId: `code-calls:${session}:${turn.id}:${item.id}`,
							},
						}),
			),
			(turn.state !== "running" || last) &&
				TurnFooter(h, {
					key: `${session}:${turn.id}`,
					elapsed: Math.max(0, Number.isNaN(elapsed) ? 0 : elapsed),
					at: turn.endedAt ?? undefined,
					state: turn.state,
					model,
					...(turn.tokens > 0 ? { tokens: turn.tokens } : {}),
					copy: answer?._tag === "Text" ? answer.body : undefined,
				}),
		)
}
