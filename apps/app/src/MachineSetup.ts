import {
	ArrangeChange,
	Arranged,
	CommandLine,
	FolderPath,
	ModelName,
} from "@kira/board/MachineArranging"
import type { ArrangedFolder, ArrangedTool } from "@kira/board/MachineArranging"
import { NamedTool } from "@kira/board/MachineWords"
import * as stylex from "@stylexjs/stylex"
import { Effect, Layer, Option, Schema } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import { AsyncResult } from "effect/reactivity"
import { Command, Query, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AppCommand } from "./AppCommand.ts"
import { harnessLabel } from "./Code.ts"
import { call } from "./CodeRun.ts"
import { liveProjectsOf, Projects } from "./Kira.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Input, Select } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, family, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// How one of the reader's own machines is set up, on the Machines page: the folder each project's
// sessions start in, and the model each tool starts on. Read from the machine as the page opens and
// changed there: the machine keeps both, and kira keeps neither. Nobody else is shown any of it.

/** How a machine is set up, as it says now. */
export class MachineSetupOf extends Query.Service<MachineSetupOf>()("kira/MachineSetupOf", {
	args: { id: Schema.String },
	success: Arranged,
	/** the server's words for why not */
	error: Schema.String,
	staleTime: 0,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(HttpClient.HttpClient),
			(http) =>
				({ id }) =>
					call(http, HttpClientRequest.get(`/api/code/machines/${id}/setup`), Arranged),
		),
	)
}

/** Changes one thing of it, on the machine. Answers what the machine made of it. */
export class ArrangeMachine extends AppCommand.Service<ArrangeMachine>()("kira/ArrangeMachine", {
	args: { id: Schema.String, change: ArrangeChange },
	success: Arranged,
	error: Schema.String,
	invalidates: () => [MachineSetupOf],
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
	form: { display: "flex", flexWrap: "wrap", alignItems: "flex-end", gap: space.sm, minWidth: 0 },
})

/** Why a folder can't be used, in words. */
const FAULTS = {
	missing: "There is no such folder on this machine.",
	no_repository: "That folder is not in a git repository.",
	clone_failed: "This machine could not clone that repository.",
	not_kept:
		"This machine could not read or write the file it keeps this in (folders.json or models.json, beside its sign-in). Nothing was changed.",
} as const

const PATH_WORDS = "A folder starts with / or ~/."
const COMMAND_WORDS =
	"A command line is one line, with no control characters, up to 500 characters."
const COMMAND_HELP = "Run by sh in the session's worktree. The first words are in $KIRA_PROMPT."
const AGENT_WORDS =
	"An agent needs a name, and a command of one line, up to 400 characters, that starts it."
const AGENT_COMMAND_MOST = 400
const MODEL_WORDS = "A model's name has no spaces and doesn't start with a dash."

/** What is being changed: one thing at a time. */
const Editing = Schema.Union([
	Schema.TaggedStruct("Nothing", {}),
	/** `project` is "" until one is picked */
	Schema.TaggedStruct("Folder", { project: Schema.String, path: Schema.String }),
	Schema.TaggedStruct("Model", { tool: NamedTool, model: Schema.String }),
	Schema.TaggedStruct("Command", { command: Schema.String }),
])
const NOTHING = { _tag: "Nothing" } as const

/** What came of the last change: `back` undoes it. */
const Came = Schema.Union([
	Schema.TaggedStruct("Nothing", {}),
	Schema.TaggedStruct("Sending", { change: ArrangeChange, back: ArrangeChange }),
	Schema.TaggedStruct("Saved", { change: ArrangeChange, back: ArrangeChange }),
	Schema.TaggedStruct("Refused", { why: Schema.String }),
])

/** The form that adds an agent: shut, or being filled in. */
const AgentForm = Schema.Union([
	Schema.TaggedStruct("Closed", {}),
	Schema.TaggedStruct("Adding", { name: Schema.String, command: Schema.String }),
])
const CLOSED = { _tag: "Closed" } as const

/** What testing an agent's command stands at: not asked, being run, or what it said. */
const Probe = Schema.Union([
	Schema.TaggedStruct("Nothing", {}),
	Schema.TaggedStruct("Testing", { id: Schema.String }),
	Schema.TaggedStruct("Said", { id: Schema.String, words: Schema.String }),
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
	ClickedModel: { tool: NamedTool, model: Schema.String },
	ClickedCommand: { command: Schema.String },
	PickedProject: { project: Schema.String },
	TypedPath: { path: Schema.String },
	TypedModel: { model: Schema.String },
	TypedCommand: { command: Schema.String },
	Canceled: {},
	Submitted: {},
	/** a change, and the one that puts it back */
	Changed: { change: ArrangeChange, back: ArrangeChange },
	Settled: { arranged: Arranged },
	Failed: { error: Schema.String },
	ClickedAddAgent: {},
	TypedAgentName: { text: Schema.String },
	TypedAgentCommand: { text: Schema.String },
	SubmittedAgent: {},
	ClickedTestAgent: { id: Schema.String },
	ClickedRemoveAgent: { id: Schema.String },
	/** what the machine made of an agent's command */
	AgentTested: { id: Schema.String, words: Schema.String },
})

const isNamedTool = Schema.is(NamedTool)
const isPath = Schema.is(FolderPath)
const isModel = Schema.is(ModelName)
const isCommand = Schema.is(CommandLine)

const modelWords = ({ tool, installed, model, usual, command }: ArrangedTool): string =>
	tool === "other"
		? (command ?? "Not set")
		: (model ??
			(usual === null
				? installed
					? "The tool's own choice"
					: "Not on this machine"
				: `${usual}, as the connector was started`))

export const MachineSetup = Html.component({
	name: "MachineSetup",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		editing: Editing,
		came: Came,
		/** the agent being added, until it is saved */
		agentForm: AgentForm.pipe(Schema.withDecodingDefaultKey(Effect.succeed(CLOSED))),
		/** what testing an agent's command said, in words */
		probe: Probe.pipe(Schema.withDecodingDefaultKey(Effect.succeed(NOTHING))),
	}),
	message: SetupMessage,
	// a request that was out is not asked again by Back or a reload: nothing is on its way
	restore: (model) => ({
		...model,
		came: model.came._tag === "Sending" ? NOTHING : model.came,
		probe: model.probe._tag === "Testing" ? NOTHING : model.probe,
	}),
	queries: {
		setup: { query: MachineSetupOf, args: ({ props }) => ({ id: props.id }) },
		projects: { query: Projects, args: () => ({}) },
	},
}).make({
	init: () => ({ editing: NOTHING, came: NOTHING, agentForm: CLOSED, probe: NOTHING }),
	update: ($, message) => {
		const { editing, came, agentForm } = $.model
		const refused = (why: string) => $.evolve({ came: { _tag: "Refused", why } as const })
		const projects = liveProjectsOf($.queries.projects)
		const arrangement = Option.getOrUndefined(
			Option.flatMap(AsyncResult.value($.queries.setup), (read) =>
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
					agentForm: CLOSED,
					came: NOTHING,
				}),
			ClickedModel: ({ tool, model }) =>
				$.evolve({
					editing: { _tag: "Model", tool, model } as const,
					agentForm: CLOSED,
					came: NOTHING,
				}),
			ClickedAddAgent: () =>
				$.evolve({
					editing: NOTHING,
					agentForm: { _tag: "Adding", name: "", command: "" } as const,
					probe: NOTHING,
					came: NOTHING,
				}),
			TypedAgentName: ({ text }) =>
				agentForm._tag === "Adding"
					? $.evolve({ agentForm: { ...agentForm, name: text } })
					: $.model,
			TypedAgentCommand: ({ text }) =>
				agentForm._tag === "Adding"
					? $.evolve({ agentForm: { ...agentForm, command: text } })
					: $.model,
			SubmittedAgent: () => {
				if (agentForm._tag !== "Adding") {
					return $.model
				}
				const name = agentForm.name.trim()
				const command = agentForm.command.trim()
				if (name === "" || !isCommand(command) || command.length > AGENT_COMMAND_MOST) {
					return refused(AGENT_WORDS)
				}
				const agents = arrangement?.agents ?? []
				const id = agentIdOf(
					name,
					agents.map((each) => each.id),
				)
				return send(
					{ _tag: "Agents", agents: [...agents, { id, name, command }] },
					{ _tag: "Agents", agents },
				)
			},
			ClickedTestAgent: ({ id }) => {
				const agent = (arrangement?.agents ?? []).find((each) => each.id === id)
				if (agent === undefined) {
					return refused("The agent is gone from this machine's list.")
				}
				return $.evolve({ probe: { _tag: "Testing", id } as const }).run(
					ArrangeMachine.make({
						id: $.props.id,
						change: { _tag: "TestAgent", command: agent.command },
					}).pipe(
						Command.match({
							onSuccess: (arranged) => {
								switch (arranged._tag) {
									case "Probe": {
										return SetupMessage.AgentTested({ id, words: arranged.words })
									}
									case "Refused": {
										return SetupMessage.Failed({ error: FAULTS[arranged.why] })
									}
									case "Stands": {
										return SetupMessage.Failed({ error: "The machine did not say what it found." })
									}
								}
							},
							onFailure: (error: string) => SetupMessage.Failed({ error }),
						}),
					),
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
			AgentTested: ({ id, words }) => $.evolve({ probe: { _tag: "Said", id, words } as const }),
			PickedProject: ({ project }) =>
				editing._tag === "Folder" ? $.evolve({ editing: { ...editing, project } }) : $.model,
			TypedPath: ({ path }) =>
				editing._tag === "Folder" ? $.evolve({ editing: { ...editing, path } }) : $.model,
			ClickedCommand: ({ command }) =>
				$.evolve({
					editing: { _tag: "Command", command } as const,
					agentForm: CLOSED,
					came: NOTHING,
				}),
			TypedModel: ({ model }) =>
				editing._tag === "Model" ? $.evolve({ editing: { ...editing, model } }) : $.model,
			TypedCommand: ({ command }) =>
				editing._tag === "Command" ? $.evolve({ editing: { ...editing, command } }) : $.model,
			Canceled: () => $.evolve({ editing: NOTHING, agentForm: CLOSED, came: NOTHING }),
			Submitted: () => {
				if (editing._tag === "Nothing") {
					return $.model
				}
				if (editing._tag === "Command") {
					// an emptied field takes the command away
					const command = editing.command.trim() === "" ? null : editing.command.trim()
					const was = arrangement?.tools.find((each) => each.tool === "other")?.command ?? null
					return command !== null && !isCommand(command)
						? refused(COMMAND_WORDS)
						: send({ _tag: "Command", command }, { _tag: "Command", command: was })
				}
				if (editing._tag === "Model") {
					const { tool } = editing
					// an emptied field leaves the model to the tool again
					const model = editing.model.trim() === "" ? null : editing.model.trim()
					const was = arrangement?.tools.find((each) => each.tool === tool)?.model ?? null
					return model !== null && !isModel(model)
						? refused(MODEL_WORDS)
						: send({ _tag: "Model", tool, model }, { _tag: "Model", tool, model: was })
				}
				const { project } = editing
				const path = editing.path.trim()
				if (project === "") {
					return refused("Pick a project first.")
				}
				const was = arrangement?.folders.find((each) => each.project.id === project)?.path ?? null
				// an emptied path with a repository on the workspace: clone it here with this
				// machine's own git, and the folder is where it was cloned
				const repo = path === "" ? (projects.find(({ id }) => id === project)?.repo ?? null) : null
				if (repo !== null) {
					return send({ _tag: "Clone", project, repo }, { _tag: "Folder", project, path: was })
				}
				return isPath(path)
					? send({ _tag: "Folder", project, path }, { _tag: "Folder", project, path: was })
					: refused(PATH_WORDS)
			},
			Changed: ({ change, back }) => send(change, back),
			Settled: ({ arranged }) =>
				arranged._tag === "Refused"
					? refused(FAULTS[arranged.why])
					: came._tag === "Sending"
						? $.evolve({
								editing: NOTHING,
								agentForm: CLOSED,
								came: { ...came, _tag: "Saved" } as const,
							})
						: $.model,
			Failed: ({ error }) =>
				$.evolve({ came: { _tag: "Refused", why: error } as const, probe: NOTHING }),
		})
	},
	view: (h, model) => {
		const { setup } = h.queries
		const why = Option.getOrUndefined(AsyncResult.error(setup))
		const read = Option.getOrUndefined(AsyncResult.value(setup))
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
		const { editing, came, agentForm, probe } = model
		const projects = liveProjectsOf(h.queries.projects)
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
						),
					ends,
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
		const adding = agentForm._tag === "Adding" ? agentForm : null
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
						.children("Leave the folder empty on a project with a repository to clone it here."),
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
				.key("models")
				.attrs(sx(styles.part))
				.children(
					h.h3.attrs(sx(styles.head)).children("Models"),
					h.ul.attrs(sx(styles.list)).children(
						// an agent is not a tool: the agents have their own section
						arrangement.tools
							.filter((each) => each.tool !== "acp")
							.map((tool) => {
								const name = harnessLabel(tool.tool)
								const other = tool.tool === "other"
								return h.li.key(tool.tool).children(
									editing._tag === "Command" && other
										? h.form
												.attrs({ "aria-label": `Command line of ${name}`, ...sx(styles.form) })
												.on("submit", () => SetupMessage.Submitted())
												.children(
													h.label.attrs(sx(styles.field)).children(
														`Command line of ${name}`,
														Input(h, { size: "sm" })
															.attrs({
																type: "text",
																autocomplete: "off",
																spellcheck: "false",
																"aria-label": `Command line of ${name}`,
																placeholder: 'aider --message "$KIRA_PROMPT"',
															})
															.value(editing.command)
															.on("input", ({ value }) =>
																SetupMessage.TypedCommand({ command: value }),
															),
														h.span.attrs(sx(styles.path)).children(COMMAND_HELP),
													),
													ends,
												)
										: editing._tag === "Model" && editing.tool === tool.tool
											? h.form
													.attrs({ "aria-label": `Model of ${name}`, ...sx(styles.form) })
													.on("submit", () => SetupMessage.Submitted())
													.children(
														h.label.attrs(sx(styles.field)).children(
															`Model of ${name}`,
															Input(h, { size: "sm" })
																.attrs({
																	type: "text",
																	autocomplete: "off",
																	spellcheck: "false",
																	"aria-label": `Model of ${name}`,
																	placeholder: "Empty: the tool's own choice",
																})
																.value(editing.model)
																.on("input", ({ value }) =>
																	SetupMessage.TypedModel({ model: value }),
																),
														),
														ends,
													)
											: h.div.attrs(sx(styles.row)).children(
													h.span
														.attrs(sx(styles.words))
														.children(
															name,
															h.span.attrs(sx(styles.path)).children(modelWords(tool)),
														),
													other
														? h.span.attrs(sx(styles.tools)).children(
																press("Change", `Change the command line of ${name}`)
																	.on(
																		"click",
																		SetupMessage.ClickedCommand({
																			command: tool.command ?? "",
																		}),
																	)
																	.children(tool.command === null ? "Set" : "Change"),
																tool.command !== null &&
																	press("Remove", `Remove the command line of ${name}`)
																		.on(
																			"click",
																			SetupMessage.Changed({
																				change: { _tag: "Command", command: null },
																				back: { _tag: "Command", command: tool.command },
																			}),
																		)
																		.children("Remove"),
															)
														: isNamedTool(tool.tool) &&
																tool.installed &&
																press("Change", `Change the model of ${name}`)
																	.on(
																		"click",
																		SetupMessage.ClickedModel({
																			tool: tool.tool,
																			model: tool.model ?? "",
																		}),
																	)
																	.children("Change"),
												),
								)
							}),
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
							"An agent starts coding sessions on this machine, by its command. Test runs the command and says what it found.",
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
												probe._tag === "Testing" &&
													probe.id === agent.id &&
													h.span.attrs({ role: "status", ...sx(styles.path) }).children("Testing…"),
												probe._tag === "Said" &&
													probe.id === agent.id &&
													h.span
														.attrs({ role: "status", ...sx(styles.path) })
														.children(probe.words),
											),
										h.span.attrs(sx(styles.tools)).children(
											press("Test", `Test the agent ${agent.name}`)
												.disabled(busy || probe._tag === "Testing")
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
					adding === null
						? h.div.children(
								Button(h, { size: "sm" })
									.disabled(busy)
									.on("click", SetupMessage.ClickedAddAgent())
									.children("Add an agent"),
							)
						: h.form
								.attrs({ "aria-label": "A new agent", ...sx(styles.form) })
								.on("submit", () => SetupMessage.SubmittedAgent())
								.children(
									h.label
										.key("name")
										.attrs(sx(styles.field))
										.children(
											"Name",
											Input(h, { size: "sm" })
												.attrs({
													type: "text",
													autocomplete: "off",
													"aria-label": "Agent name",
													placeholder: "omp",
												})
												.value(adding.name)
												.on("input", ({ value }) => SetupMessage.TypedAgentName({ text: value })),
										),
									h.label
										.key("command")
										.attrs(sx(styles.field))
										.children(
											"Command",
											Input(h, { size: "sm" })
												.attrs({
													type: "text",
													autocomplete: "off",
													spellcheck: "false",
													"aria-label": "Agent command",
													placeholder: "omp acp",
												})
												.value(adding.command)
												.on("input", ({ value }) =>
													SetupMessage.TypedAgentCommand({ text: value }),
												),
										),
									ends,
								),
				),
			came._tag === "Refused" && InlineNotice(h, { tone: "danger", text: came.why }),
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
