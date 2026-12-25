import { ArrangeChange, Arranged, CommandLine, ProbeResult } from "@kira/board/MachineArranging"
import type { ArrangedFolder, BotFolder, PlanLimit } from "@kira/board/MachineArranging"
import { CONNECTOR } from "@kira/wire/ConnectorInstall"
import * as stylex from "@stylexjs/stylex"
import { Effect, Layer, Option, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { Command, Query, UiSchema, Validation } from "effect/ui"
import { Html } from "effect/ui/html"
import { AppCommand } from "./AppCommand.ts"
import { call, readFrom, Unread, unreadWords } from "./CodeRun.ts"
import { fullMoment } from "./Dates.ts"
import { CodeProjects, liveProjectsOf, ProjectGet, Projects } from "./Kira.ts"
import { FAULTS, isPath, PATH_WORDS } from "./MachineFolder.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { ConfirmDialog } from "./ui/uicontext/components/Dialog.ts"
import { Input, Select } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, family, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

// How one of the reader's own machines is set up, on the Machines page: the folder each project's
// sessions start in, and the agents it runs. Read from the machine as the page opens and
// changed there: the machine keeps both, and kira keeps neither. Nobody else is shown any of it.

/** How a machine is set up, as it says now. */
export class MachineSetupOf extends Query.Service<MachineSetupOf>()("kira/MachineSetupOf", {
	args: { id: Schema.String },
	success: Arranged,
	/** the server's words for why not */
	error: Unread,
	staleTime: 0,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id }) =>
					readFrom(http, HttpClientRequest.get(`/api/code/machines/${id}/setup`), Arranged),
		),
	)
}

/** Changes one thing of it, on the machine. Answers what the machine made of it. */
export class ArrangeMachine extends AppCommand.Service<ArrangeMachine>()("kira/ArrangeMachine", {
	args: { id: Schema.String, change: ArrangeChange },
	success: Arranged,
	error: Schema.String,
	invalidates: ({ change }) =>
		change._tag === "Defaults"
			? change.confirm
				? [ProjectGet.entry({ id: change.project })]
				: []
			: [MachineSetupOf],
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id, change }) =>
					HttpClientRequest.post(`/api/code/machines/${id}/setup`).pipe(
						HttpClientRequest.bodyJson({ change }),
						Effect.mapError(() => "This couldn't be sent."),
						Effect.flatMap((request) => call(http, request, Arranged)),
					),
		),
	)
}

export const MachineSetupLayers = Layer.mergeAll(MachineSetupOf.layer, ArrangeMachine.layer)

/** "5-hour limit: 62% used, begins again Dec 24, 2026, 4:00 PM". */
export const planWords = ({ name, percent, resets, reached }: PlanLimit): string => {
	const used = reached ? "reached" : percent === null ? null : `${Math.round(percent)}% used`
	const again = resets === null ? null : `begins again ${fullMoment(resets)}`
	return `${name}: ${[used, again].filter((each) => each !== null).join(", ")}`
}

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	part: { display: "flex", flexDirection: "column", gap: space.xs, minWidth: 0 },
	head: { margin: 0, fontSize: font.sm, fontWeight: 500, color: color.fg },
	note: { margin: 0, fontSize: font.sm, lineHeight: 1.5, color: color.muted },
	list: {
		margin: 0,
		padding: 0,
		listStyle: "none",
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
	},
	row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm, minWidth: 0 },
	// the words take the line, and the tools go under them where there is no room for both
	words: {
		display: "flex",
		flexDirection: "column",
		flexGrow: 1,
		flexBasis: 200,
		minWidth: 0,
		fontSize: font.sm,
		color: color.fg,
	},
	path: {
		fontFamily: family.mono,
		fontSize: font.meta,
		color: color.muted,
		overflowWrap: "anywhere",
	},
	fault: { fontSize: font.sm, color: color.danger },
	tools: { display: "inline-flex", gap: space.xs },
	field: {
		display: "flex",
		flexDirection: "column",
		gap: space.xs,
		flexGrow: 1,
		flexBasis: 200,
		minWidth: 0,
		fontSize: font.sm,
		color: color.muted,
	},
	refused: { flexBasis: "100%" },
	form: { display: "flex", flexWrap: "wrap", alignItems: "flex-end", gap: space.sm, minWidth: 0 },
})

/** The projects a folder may be kept for: those of Issues and those of Code, each once. */
const withCodeProjects = <P extends { readonly id: string }>(
	projects: ReadonlyArray<P>,
	codeProjects: ReadonlyArray<P>,
): ReadonlyArray<P> => [
	...projects,
	...codeProjects.filter((each) => !projects.some((known) => known.id === each.id)),
]

/** What a bot is called whose folder is there, and that is none of the reader's here. */
const UNKNOWN_BOT = "A bot kira doesn't know"

const AGENT_COMMAND_WORDS = "One line with no control characters"
const AGENT_COMMAND_MOST = 400

/** The fields of the form that adds an agent: what each needs, said where it is wrong. */
const AgentValidation = Validation.make({
	name: {
		required: "Give the agent a name",
		rules: [[(name) => name.trim() !== "", "Give the agent a name"], Validation.Rule.maxLength(80)],
	},
	command: {
		required: "Give the command that starts it",
		rules: [
			Validation.Rule.maxLength(AGENT_COMMAND_MOST, `At most ${AGENT_COMMAND_MOST} characters`),
			Validation.Rule.fromSchema(CommandLine, AGENT_COMMAND_WORDS),
		],
	},
})
const AgentField = Schema.Literals(["name", "command"])

/** What is being changed: one thing at a time. */
const Editing = Schema.Union([
	Schema.TaggedStruct("Nothing", {}),
	/** `project` is "" until one is picked */
	Schema.TaggedStruct("Folder", { project: Schema.String, path: Schema.String }),
	/** an agent being added: its form, until it is saved */
	Schema.TaggedStruct("Agent", { form: AgentValidation.State }),
	/** the bot whose folder is to be deleted, until its person says so */
	Schema.TaggedStruct("BotFolder", { bot: Schema.String }),
])
const NOTHING = { _tag: "Nothing" } as const

/** What came of the last change: `back` undoes it. */
const Came = Schema.Union([
	Schema.TaggedStruct("Nothing", {}),
	Schema.TaggedStruct("Sending", { change: ArrangeChange, back: ArrangeChange }),
	Schema.TaggedStruct("Saved", { change: ArrangeChange, back: ArrangeChange }),
	/** a bot's folder is gone, which nothing puts back */
	Schema.TaggedStruct("Deleted", {}),
	Schema.TaggedStruct("Refused", { why: Schema.String }),
	/** what the machine found when an agent of its was tested, by the agent's id: two may have one command */
	Schema.TaggedStruct("Tested", { agent: Schema.String, result: ProbeResult }),
])

/** An id for a new agent from its name, one that no agent here has. */
const agentIdOf = (name: string, taken: ReadonlyArray<string>): string => {
	const base =
		name
			.toLowerCase()
			.replaceAll(/[^a-z0-9]+/g, "-")
			.replaceAll(/^-+|-+$/g, "") || "agent"
	let id = base
	for (let n = 2; taken.includes(id); n++) {
		id = `${base}-${n}`
	}
	return id
}

const SetupMessage = UiSchema.TaggedEnum({
	ClickedFolder: { project: Schema.String, path: Schema.String },
	PickedProject: { project: Schema.String },
	TypedPath: { path: Schema.String },
	Canceled: {},
	Submitted: {},
	/** a change, and the one that puts it back */
	Changed: { change: ArrangeChange, back: ArrangeChange },
	Settled: { arranged: Arranged },
	Failed: { error: Schema.String },
	ClickedAddAgent: {},
	ChangedAgentField: { name: AgentField, value: Schema.String },
	LeftAgentField: { name: AgentField },
	ClickedTestAgent: { id: Schema.String },
	ClickedRemoveAgent: { id: Schema.String },
	ClickedDeleteBotFolder: { bot: Schema.String },
	ConfirmedDeleteBotFolder: {},
})

/** What a probe of an agent's command learned, in words for its person: one for each case. */
const probeWords = (result: ProbeResult): string => {
	switch (result._tag) {
		case "Works": {
			const who = `${result.name ?? "It"}${result.version === null ? "" : ` ${result.version}`}`
			return `${who} speaks the agent protocol${result.loadSession ? " and can pick a session back up" : ""}.${result.authMethods.length > 0 ? ` It signs in with: ${result.authMethods.join(", ")}.` : ""}`
		}
		case "NotInstalled": {
			return "It is not installed on this machine, or the connector cannot find it. Install it, then test again."
		}
		case "NotAcp": {
			return "It starts, but it does not speak the agent protocol. Look for an ACP mode in its own docs."
		}
		case "NoAnswer": {
			return result.detail === "" ? "It never answered." : `It never answered: ${result.detail}`
		}
		case "SignInFirst": {
			return `It needs you to sign in first: ${result.detail}`
		}
	}
}

export const MachineSetup = Html.component({
	name: "MachineSetup",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		editing: Editing,
		came: Came,
	}),
	message: SetupMessage,
	// a request that was out is not asked again by Back or a reload: nothing is on its way, nor to be deleted
	restore: (model) => ({
		editing: model.editing._tag === "BotFolder" ? NOTHING : model.editing,
		came: model.came._tag === "Sending" ? NOTHING : model.came,
	}),
	queries: {
		setup: { query: MachineSetupOf, args: ({ props }) => ({ id: props.id }) },
		projects: { query: Projects, args: () => ({}) },
		// Code's are left out of the list above, and are the ones a folder is most kept for
		codeProjects: { query: CodeProjects, args: () => ({}) },
	},
}).make({
	init: () => ({ editing: NOTHING, came: NOTHING }),
	update: ($, message) => {
		const { editing, came } = $.model
		const refused = (why: string) => $.evolve({ came: { _tag: "Refused", why } as const })
		const projects = withCodeProjects(
			liveProjectsOf($.queries.projects),
			liveProjectsOf($.queries.codeProjects),
		)
		const arrangement = Option.getOrUndefined(
			Option.flatMap(stillOpen($.queries.setup), (read) =>
				read._tag === "Stands" ? Option.some(read.arrangement) : Option.none(),
			),
		)
		const send = (change: ArrangeChange, back: ArrangeChange) =>
			came._tag === "Sending"
				? $.model
				: $.evolve({ came: { _tag: "Sending", change, back } as const }).run(
						ArrangeMachine.make({ id: $.props.id, change }).pipe(
							Command.match({
								onSuccess: (arranged) => SetupMessage.Settled({ arranged }),
								onFailure: (error: string) => SetupMessage.Failed({ error }),
							}),
						),
					)
		return SetupMessage.match(message, {
			ClickedFolder: ({ project, path }) =>
				$.evolve({
					editing: { _tag: "Folder", project, path } as const,
					came: NOTHING,
				}),
			ClickedAddAgent: () =>
				$.evolve({
					editing: {
						_tag: "Agent",
						form: AgentValidation.init({ name: "", command: "" }),
					} as const,
					came: NOTHING,
				}),
			ChangedAgentField: ({ name, value }) =>
				editing._tag === "Agent"
					? $.evolve({
							editing: { ...editing, form: AgentValidation.change(editing.form, name, value) },
						})
					: $.model,
			LeftAgentField: ({ name }) =>
				editing._tag === "Agent"
					? $.evolve({ editing: { ...editing, form: AgentValidation.blur(editing.form, name) } })
					: $.model,
			ClickedTestAgent: ({ id }) => {
				const agent = (arrangement?.agents ?? []).find((each) => each.id === id)
				// a test changes nothing: there is no change to put back
				return agent === undefined
					? refused("The agent is gone from this machine's list.")
					: send(
							{ _tag: "TestAgent", command: agent.command, agent: id },
							{ _tag: "TestAgent", command: agent.command, agent: id },
						)
			},
			ClickedRemoveAgent: ({ id }) => {
				const agents = arrangement?.agents ?? []
				return agents.some((each) => each.id === id)
					? send(
							{ _tag: "Agents", agents: agents.filter((each) => each.id !== id) },
							{ _tag: "Agents", agents },
						)
					: refused("The agent is gone from this machine's list.")
			},
			ClickedDeleteBotFolder: ({ bot }) =>
				$.evolve({ editing: { _tag: "BotFolder", bot } as const, came: NOTHING }),
			ConfirmedDeleteBotFolder: () =>
				editing._tag === "BotFolder"
					? send(
							{ _tag: "DeleteBotFolder", bot: editing.bot },
							{ _tag: "DeleteBotFolder", bot: editing.bot },
						)
					: $.model,
			PickedProject: ({ project }) =>
				editing._tag === "Folder" ? $.evolve({ editing: { ...editing, project } }) : $.model,
			TypedPath: ({ path }) =>
				editing._tag === "Folder" ? $.evolve({ editing: { ...editing, path } }) : $.model,
			Canceled: () => $.evolve({ editing: NOTHING, came: NOTHING }),
			Submitted: () => {
				if (editing._tag === "Nothing" || editing._tag === "BotFolder") {
					return $.model
				}
				if (editing._tag === "Agent") {
					const form = AgentValidation.submit(editing.form)
					return Option.match(AgentValidation.validate(form).value, {
						onNone: () => $.evolve({ editing: { ...editing, form } }),
						onSome: (typed) => {
							const name = typed.name.trim()
							const agents = arrangement?.agents ?? []
							const id = agentIdOf(
								name,
								agents.map((each) => each.id),
							)
							return send(
								{
									_tag: "Agents",
									agents: [...agents, { id, name, command: typed.command.trim() }],
								},
								{ _tag: "Agents", agents },
							)
						},
					})
				}
				const { project } = editing
				const path = editing.path.trim()
				if (project === "") {
					return refused("Pick a project first.")
				}
				const was = arrangement?.folders.find((each) => each.project.id === project)?.path ?? null
				// an emptied path with a repository on the project: clone it here with this
				// machine's own git, and the folder is where it was cloned
				const repo = path === "" ? (projects.find(({ id }) => id === project)?.repo ?? null) : null
				if (repo !== null) {
					return send({ _tag: "Clone", project, repo }, { _tag: "Folder", project, path: was })
				}
				const origin = projects.find(({ id }) => id === project)?.repo ?? null
				return isPath(path)
					? send(
							{ _tag: "Folder", project, path, ...(origin === null ? {} : { repo: origin }) },
							{ _tag: "Folder", project, path: was },
						)
					: refused(PATH_WORDS)
			},
			Changed: ({ change, back }) => send(change, back),
			Settled: ({ arranged }) => {
				switch (arranged._tag) {
					case "Refused": {
						return refused(FAULTS[arranged.why])
					}
					case "Defaults":
						return $.model
					// a project's own page tries its tool servers
					case "Tried":
						return $.model
					case "Probe": {
						// a test's answer, to the test that asked
						return came._tag === "Sending" && came.change._tag === "TestAgent"
							? $.evolve({
									came: {
										_tag: "Tested",
										agent: came.change.agent ?? "",
										result: arranged.result,
									} as const,
								})
							: $.model
					}
					case "Stands": {
						return came._tag === "Sending"
							? $.evolve({
									editing: NOTHING,
									came:
										came.change._tag === "DeleteBotFolder"
											? ({ _tag: "Deleted" } as const)
											: ({ ...came, _tag: "Saved" } as const),
								})
							: $.model
					}
				}
			},
			Failed: ({ error }) => refused(error),
		})
	},
	view: (h, model) => {
		const { setup } = h.queries
		const why = Option.getOrUndefined(Option.map(AsyncResult.error(setup), unreadWords))
		const read = Option.getOrUndefined(stillOpen(setup))
		if (read === undefined || read._tag !== "Stands" || why !== undefined) {
			return h.p
				.attrs(sx(styles.note))
				.children(
					why ??
						(read === undefined
							? "Reading how this machine is set up…"
							: read._tag === "Refused"
								? FAULTS[read.why]
								: FAULTS.not_kept),
				)
		}
		const { arrangement } = read
		const { editing, came } = model
		const projects = withCodeProjects(
			liveProjectsOf(h.queries.projects),
			liveProjectsOf(h.queries.codeProjects),
		)
		const busy = came._tag === "Sending"
		const press = (label: string, named: string) =>
			Button(h, { size: "sm", emphasis: "ghost" })
				.key(label)
				.attrs({ "aria-label": named })
				.disabled(busy)
		const ends = h.span
			.key("ends")
			.attrs(sx(styles.tools))
			.children(
				Button(h, { size: "sm", type: "submit" }).disabled(busy).children("Save"),
				Button(h, { size: "sm", emphasis: "ghost" })
					.on("click", SetupMessage.Canceled())
					.children("Cancel"),
			)
		const refusal = came._tag === "Refused" && InlineNotice(h, { tone: "danger", text: came.why })
		// said in the form that was refused, not under what follows it
		const refusedHere = refusal && h.div.key("refused").attrs(sx(styles.refused)).children(refusal)
		const folderForm = (
			editing: { readonly project: string; readonly path: string },
			fixed: boolean,
		) =>
			h.form
				.attrs({ "aria-label": "A project's folder", ...sx(styles.form) })
				.on("submit", () => SetupMessage.Submitted())
				.children(
					!fixed &&
						h.label
							.key("project")
							.attrs(sx(styles.field))
							.children(
								"Project",
								Select(h, { size: "sm" })
									.attrs({ "aria-label": "Project" })
									.value(editing.project)
									.on("change", ({ value }) => SetupMessage.PickedProject({ project: value }))
									.children(
										h.option.key("none").attrs({ value: "" }).children("Pick a project"),
										projects
											.filter(
												({ id }) => !arrangement.folders.some((each) => each.project.id === id),
											)
											.map(({ id, title }) =>
												h.option.key(id).attrs({ value: id }).children(title),
											),
									),
							),
					arrangement.offered.length > 0 &&
						h.label
							.key("offered")
							.attrs(sx(styles.field))
							.children(
								"A repository there",
								Select(h, { size: "sm" })
									.attrs({ "aria-label": "A repository there" })
									.value(arrangement.offered.includes(editing.path) ? editing.path : "")
									.on("change", ({ value }) => SetupMessage.TypedPath({ path: value }))
									.children(
										h.option.key("typed").attrs({ value: "" }).children("Type its path"),
										arrangement.offered.map((path) =>
											h.option.key(path).attrs({ value: path }).children(path),
										),
									),
							),
					h.label
						.key("path")
						.attrs(sx(styles.field))
						.children(
							"Folder",
							Input(h, { size: "sm" })
								.attrs({
									type: "text",
									autocomplete: "off",
									spellcheck: "false",
									"aria-label": "Folder",
									placeholder: "~/code/app",
								})
								.value(editing.path)
								.on("input", ({ value }) => SetupMessage.TypedPath({ path: value })),
							projects.some(({ id, repo }) => id === editing.project && repo !== null) &&
								"Left empty, its repository is cloned here.",
						),
					ends,
					refusedHere,
				)
		const folderRow = ({ project, path, fault }: ArrangedFolder) => {
			const title = projects.find(({ id }) => id === project.id)?.title ?? project.title
			return h.li.key(project.id).children(
				editing._tag === "Folder" && editing.project === project.id
					? folderForm(editing, true)
					: h.div.attrs(sx(styles.row)).children(
							h.span
								.attrs(sx(styles.words))
								.children(
									title,
									h.span.attrs(sx(styles.path)).children(path),
									fault !== null && h.span.attrs(sx(styles.fault)).children(FAULTS[fault]),
								),
							h.span.attrs(sx(styles.tools)).children(
								press("Change", `Change the folder of ${title}`)
									.on("click", SetupMessage.ClickedFolder({ project: project.id, path }))
									.children("Change"),
								press("Remove", `Remove the folder of ${title}`)
									.on(
										"click",
										SetupMessage.Changed({
											change: { _tag: "Folder", project: project.id, path: null },
											back: { _tag: "Folder", project: project.id, path },
										}),
									)
									.children("Remove"),
							),
						),
			)
		}
		const adding = editing._tag === "Agent" ? AgentValidation.validate(editing.form).fields : null
		// what a test of an agent stands at, by the agent it was run for
		const testing = came._tag === "Sending" && came.change._tag === "TestAgent"
		const testedWords = (agent: string): string | null => {
			if (testing && came.change._tag === "TestAgent" && came.change.agent === agent) {
				return "Testing…"
			}
			return came._tag === "Tested" && came.agent === agent ? probeWords(came.result) : null
		}
		const agentField = (name: "name" | "command", label: string, placeholder: string) => {
			const field = adding?.[name]
			const invalid = field?._tag === "Invalid"
			return h.label
				.key(name)
				.attrs(sx(styles.field))
				.children(
					label,
					Input(h, { size: "sm" })
						.attrs({
							type: "text",
							autocomplete: "off",
							spellcheck: "false",
							"aria-label": `Agent ${name}`,
							"aria-invalid": invalid ? "true" : undefined,
							"aria-describedby": h.id(`agent-${name}-error`),
							placeholder,
						})
						.value(field?.value ?? "")
						.on("input", ({ value }) => SetupMessage.ChangedAgentField({ name, value }))
						.on("blur", SetupMessage.LeftAgentField({ name })),
					h.span
						.attrs({ id: h.id(`agent-${name}-error`), ...sx(styles.fault) })
						.children(field?._tag === "Invalid" ? field.errors[0] : null),
				)
		}
		const botFolderRow = ({ bot, path, name, here }: BotFolder) =>
			h.li.key(bot).children(
				h.div.attrs(sx(styles.row)).children(
					h.span
						.attrs(sx(styles.words))
						.children(
							name ?? UNKNOWN_BOT,
							h.span.attrs(sx(styles.path)).children(path),
							here === true &&
								h.span
									.attrs(sx(styles.note))
									.children("It runs on this machine. Move it on its page to delete this."),
						),
					here !== true &&
						h.span.attrs(sx(styles.tools)).children(
							press("Delete", `Delete the folder of ${name ?? path}`)
								.on("click", SetupMessage.ClickedDeleteBotFolder({ bot }))
								.children("Delete…"),
						),
				),
			)
		const botFolders = arrangement.botFolders ?? []
		const deleting =
			editing._tag === "BotFolder" ? botFolders.find(({ bot }) => bot === editing.bot) : undefined
		const addingFolder =
			editing._tag === "Folder" &&
			!arrangement.folders.some((each) => each.project.id === editing.project)
				? editing
				: null
		return h.div.attrs({ role: "group", "aria-label": "Setup", ...sx(styles.root) }).children(
			h.div
				.key("folders")
				.attrs(sx(styles.part))
				.children(
					h.h3.attrs(sx(styles.head)).children("Folders"),
					h.p
						.attrs(sx(styles.note))
						.children(
							`A project's sessions start in its folder. Every other session starts in ${arrangement.start}.`,
						),
					arrangement.folders.length > 0 &&
						h.ul.attrs(sx(styles.list)).children(arrangement.folders.map(folderRow)),
					addingFolder !== null
						? folderForm(addingFolder, false)
						: h.div.children(
								Button(h, { size: "sm" })
									.disabled(busy)
									.on("click", SetupMessage.ClickedFolder({ project: "", path: "" }))
									.children("Add a folder"),
							),
				),
			h.div
				.key("agents")
				.attrs(sx(styles.part))
				.children(
					h.h3.attrs(sx(styles.head)).children("Agents"),
					h.p
						.attrs(sx(styles.note))
						.children(
							`Each session here runs on one of these. Test starts it and says what it found, such as that it needs you to sign in there. What a project may run here, and whether kira may open a terminal or a browser, you say on the machine itself: run ${CONNECTOR} setup.`,
						),
					arrangement.agents.length > 0 &&
						h.ul.attrs(sx(styles.list)).children(
							arrangement.agents.map((agent) =>
								h.li.key(agent.id).children(
									h.div.attrs(sx(styles.row)).children(
										h.span
											.attrs(sx(styles.words))
											.children(
												agent.name,
												h.span.attrs(sx(styles.path)).children(agent.command),
												(arrangement.plans[agent.id] ?? []).length > 0 &&
													h.span
														.attrs(sx(styles.note))
														.children(
															(arrangement.plans[agent.id] ?? []).map(planWords).join(" · "),
														),
												(agent.variables ?? []).length > 0 &&
													h.span
														.attrs(sx(styles.note))
														.children(
															`Started with its own ${(agent.variables ?? []).join(", ")}, set on this machine. kira can't see the values.`,
														),
												testedWords(agent.id) !== null &&
													h.span
														.attrs({ role: "status", ...sx(styles.note) })
														.children(testedWords(agent.id)),
											),
										h.span.attrs(sx(styles.tools)).children(
											press("Test", `Test the agent ${agent.name}`)
												.on("click", SetupMessage.ClickedTestAgent({ id: agent.id }))
												.children("Test"),
											press("Remove", `Remove the agent ${agent.name}`)
												.on("click", SetupMessage.ClickedRemoveAgent({ id: agent.id }))
												.children("Remove"),
										),
									),
								),
							),
						),
					editing._tag !== "Agent"
						? h.div.children(
								Button(h, { size: "sm" })
									.disabled(busy)
									.on("click", SetupMessage.ClickedAddAgent())
									.children("Add an agent"),
							)
						: h.form
								.attrs({ "aria-label": "A new agent", novalidate: "", ...sx(styles.form) })
								.on("submit", () => SetupMessage.Submitted())
								.children(
									agentField("name", "Name", "omp"),
									agentField("command", "Command", "omp acp"),
									ends,
									refusedHere,
									h.p
										.key("account")
										.attrs(sx(styles.note))
										.children(
											`For a second account of an agent, run ${CONNECTOR} agent add --help on the machine.`,
										),
								),
				),
			botFolders.length > 0 &&
				h.div
					.key("bot-folders")
					.attrs(sx(styles.part))
					.children(
						h.h3.attrs(sx(styles.head)).children("Bots' folders"),
						h.p
							.attrs(sx(styles.note))
							.children(
								"A bot that runs here works in a folder of its own. It stays when the bot is moved or deleted, until you delete it.",
							),
						h.ul.attrs(sx(styles.list)).children(botFolders.map(botFolderRow)),
					),
			ConfirmDialog(h, {
				key: "delete-bot-folder",
				open: deleting !== undefined,
				title: `Delete the folder of ${deleting?.name ?? "this bot"}?`,
				description: `${deleting?.path ?? ""} and everything in it is deleted from this machine. This can't be undone.`,
				body: [refusal],
				confirmDisabled: busy,
				confirmLabel: "Delete",
				onCancel: SetupMessage.Canceled(),
				onConfirm: SetupMessage.ConfirmedDeleteBotFolder(),
			}),
			editing._tag === "Nothing" && refusal,
			came._tag === "Deleted" &&
				h.p
					.key("deleted")
					.attrs({ role: "status", ...sx(styles.note) })
					.children("Deleted from this machine."),
			came._tag === "Saved" &&
				h.div
					.key("saved")
					.attrs(sx(styles.row))
					.children(
						h.span
							.attrs({ role: "status", ...sx(styles.note) })
							.children("Saved on this machine. The next session starts this way."),
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", SetupMessage.Changed({ change: came.back, back: came.change }))
							.children("Undo"),
					),
		)
	},
})
