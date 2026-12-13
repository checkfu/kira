import { Command, Component, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Layer, Option, Schema } from "effect"
import { SecureRandom } from "effect/crypto"
import { AsyncResult } from "effect/reactivity"
import { pushesTo, secretsFrom, SENT_TO_HOST } from "@kira/board/CodeSessions"
import { repoName, vaultsOf } from "@kira/board/Projects"
import { modelLabel } from "./Code.ts"
import { CodeModels, HostCode } from "./CodeRun.ts"
import { failureText, liveProjectsOf, Projects } from "./Kira.ts"
import type { Failure } from "./kira/Client.ts"
import { Composer } from "./ui/uicontext/components/Composer.ts"
import { AgentPicker } from "./ui/uicontext/components/AgentPicker.ts"
import { EnvironmentPicker } from "./ui/uicontext/components/EnvironmentPicker.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { font, color, space } from "./ui/uicontext/components/tokens.stylex.ts"

// Starting a session: what to ask and in which project. It runs on the agents' host, on a model
// the workspace's keys can run. With no host set up, this says so.

/** The one agent the picker names: the host's. */
const HOST = "host"

const styles = stylex.create({
	tools: { display: "inline-flex", alignItems: "center", gap: space.xs, minWidth: 0 },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	shared: { marginBlockStart: space.sm, paddingInline: space.sm, fontSize: font.meta },
	from: { marginBlockEnd: space.sm, paddingInline: space.sm },
	fromLink: { color: "inherit", textDecorationLine: "underline", textUnderlineOffset: 2 },
})

/** What a session is filed under and what runs it, in a composer's tools: the project, the model. */
const pickers = <M>(
	h: Html.H<M>,
	options: {
		readonly projects: ReadonlyArray<{
			readonly id: string
			readonly title: string
			readonly repo: string | null
		}>
		readonly project: string | null
		readonly picked: (model: string) => M
		readonly pickedProject: (project: string | null) => M
		/** The models the host can run. */
		readonly models: ReadonlyArray<string>
		/** The model picked; null takes the first. */
		readonly model: string | null
	},
) =>
	h.span.attrs(sx(styles.tools)).children(
		EnvironmentPicker(h, {
			key: "project",
			allowNone: true,
			value: options.project,
			// each says the repository its sessions work on; all run in one place
			environments: options.projects.map((p) => ({
				id: p.id,
				name: p.title,
				repo: p.repo === null ? "No repository" : repoName(p.repo),
				location: "cloud" as const,
			})),
			showWhere: false,
			devices: [],
			onChange: options.pickedProject,
		}),
		AgentPicker(h, {
			key: "model",
			models: options.models.map((id) => ({ id, name: modelLabel(id) })),
			value: {
				harness: HOST,
				model: options.model ?? options.models[0] ?? "",
				effort: "default",
				fast: false,
			},
			onChange: (choice) => options.picked(choice.model),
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

/** The issue a session is started from: it works on it, and is told it. */
export const StartIssue = Schema.Struct({
	id: Schema.String,
	/** KIR-12 */
	key: Schema.String,
	title: Schema.String,
	/** the issue's page, for a link back to it */
	path: Schema.String,
})
export type StartIssue = typeof StartIssue.Type

const StartSessionMessage = UiSchema.TaggedEnum({
	PickedProject: { project: Schema.NullOr(Schema.String) },
	PickedModel: { model: Schema.String },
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

/** The models the host can run; none while unread, or when no host is set up. */
const modelsOf = (models: AsyncResult.AsyncResult<ReadonlyArray<string>, unknown>) =>
	Option.getOrElse(AsyncResult.value(models), (): ReadonlyArray<string> => [])

/** The composer a session starts from, or that nothing starts until the agents' host is connected. */
export const StartSession = Html.component({
	name: "StartSession",
	props: Schema.Struct({
		/** The project the session is filed under; the page's to hold. */
		project: Schema.NullOr(Schema.String),
		/** The message it starts from, when it does: its words are what is asked first. */
		from: Schema.NullOr(StartFrom),
		/** The issue it works on, when it is started from one: it runs on the host, told the issue. */
		issue: Schema.optional(Schema.NullOr(StartIssue)),
	}),
	// the pickers' words: Kira's, from the shell
	reads: { locale: localeSource },
	model: Schema.Struct({
		/** the host's model picked; null takes its first */
		model: Schema.NullOr(Schema.String),
		outcome: Schema.NullOr(Outcome),
	}),
	message: StartSessionMessage,
	events: StartSessionEvents,
	queries: {
		projects: { query: Projects, args: () => ({}) },
		models: { query: CodeModels, args: () => ({}) },
	},
})
	.make({
		init: () => ({
			model: null,
			outcome: null,
		}),
		update: ($, message) =>
			StartSessionMessage.match(message, {
				PickedProject: ({ project }) =>
					$.set($.model).emit(StartSessionEvents.PickedProject({ project })),
				PickedModel: ({ model }) => $.evolve({ model }),
				Sent: ({ text, request }) => {
					const model = $.model.model ?? modelsOf($.queries.models)[0]
					// sent with no host: only a session from an issue shows a composer then
					return model === undefined
						? $.evolve({
								outcome: refused(
									request,
									"A session from an issue runs on the agents' host, and none is set up here.",
								),
							})
						: $.evolve({ outcome: pending(request) }).run(
								HostCode.make({
									prompt: text,
									project: $.props.project,
									model,
									askedIn: $.props.from?.id ?? null,
									issue: $.props.issue?.id ?? null,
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
			const models = modelsOf(h.queries.models)
			const issue = h.props.issue ?? null
			// until the host's models are read there is nothing to offer or to ask for
			if (AsyncResult.isInitial(h.queries.models)) {
				return h.div
			}
			// sessions run on the agents' host: until it is connected there is nothing to start
			if (issue === null && models.length === 0) {
				return (
					h.p
						.attrs({ role: "status", ...sx(styles.note) })
						// said whole here: the first-run checklist it once pointed at shows only before a first session
						.children(
							"Sessions start once the agents' host is connected: whoever runs this workspace sets where it is and the key to it.",
						)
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
				// what it works on, and what that does
				issue !== null &&
					h.p
						.attrs(sx(styles.note, styles.from))
						.children(
							"Works on ",
							h.a
								.attrs({ href: issue.path, ...sx(styles.fromLink) })
								.children(`${issue.key} ${issue.title}`),
							". It is told the issue and the latest of its thread, and the issue moves to In progress if it has not started.",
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
						...(from === null
							? issue === null
								? {}
								: { initialDraft: `Work on ${issue.key}: ${issue.title}` }
							: { initialDraft: from.body }),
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
							picked: (id) => StartSessionMessage.PickedModel({ model: id }),
							pickedProject: (project) => StartSessionMessage.PickedProject({ project }),
							models,
							model: model.model,
						}),
					},
				}),
				// said before the first word is typed: a session is the team's to read
				h.p.attrs({ role: "note", ...sx(styles.note, styles.shared) }).children(
					[
						`Everyone in this workspace can read what you ask here and what the agent does. Only you can message it. ${SENT_TO_HOST}`,
						// a project with a repository or vaults: starting lets the session push there, with their secrets
						...liveProjectsOf(h.queries.projects).flatMap((project) =>
							project.id === h.props.project
								? [
										...(project.repo === null ? [] : [pushesTo(project.repo)]),
										...(project.vaults === null
											? []
											: [secretsFrom(vaultsOf(project.vaults).length, project.repo)]),
									]
								: [],
						),
					].join(" "),
				),
			)
		},
	})
	// its ids come from the browser's crypto, which the app's own layer keeps to itself
	.pipe(Component.provide(HostCode.layer.pipe(Layer.provide(SecureRandom.layerWebCrypto))))
