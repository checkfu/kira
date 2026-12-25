import { FolderWrites, MACHINE_FOLDERS_MOST, MachineFolders } from "@kira/board/MachineFolders"
import type { MachineFolder } from "@kira/board/MachineFolders"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { EditHostedBot, GetMe, liveProjectsOf, Machines, Projects, settledAs } from "../Kira.ts"
import { MachineSetupOf } from "../MachineSetup.ts"
import { codeMachinesHref } from "../routes.ts"
import { part as settings } from "../settings/parts.ts"
import { stillOpen } from "../StillOpen.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { FormField, Select } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { font } from "../ui/uicontext/components/tokens.stylex.ts"
import { part } from "./parts.ts"

// The folders on its person's own computers a bot may work in, for them to give and take away: a row
// for each, and a form that gives one of those a computer keeps for the workspace's projects.

const NARROW = "@media (max-width: 639px)"
const styles = stylex.create({
	title: { margin: 0, fontSize: font.base, fontWeight: 500 },
	box: { display: "flex", flexDirection: "column", gap: 8, marginBlockStart: 8 },
	means: { margin: 0, paddingInlineStart: 18, display: "flex", flexDirection: "column", gap: 4 },
	add: { display: "flex", flexWrap: "wrap", alignItems: "flex-end", gap: 8 },
	name: { overflowWrap: "anywhere" },
	// on a phone it is on a line of its own, and takes it: "without asking" is not for an ellipsis
	writes: { inlineSize: { default: 250, [NARROW]: "100%" }, flexShrink: 0 },
	path: { margin: 0, flexBasis: "100%", overflowWrap: "anywhere" },
})

const WRITES: Readonly<Record<FolderWrites, string>> = {
	no: "Only reads",
	each: "Asks before each change",
	always: "Changes files without asking",
}

/** What it means for a bot to have a folder, for its person to read before they give one. */
const MEANS: ReadonlyArray<string> = [
	"It works there only while you are in a conversation with it: never in a task, a watch, an automation or a group, and not on a day kira handed it words from outside.",
	"It reads files there without asking, unless it is set to ask before everything. What it reads goes to its model, and a web page it reads could try to get it to send that on.",
	"Even where it changes files without asking, it asks first about one that something runs or follows by itself later: a hidden file, package.json, a script, a build file. In a project, code it writes runs too when you run the project.",
	"Where it may change files, it may also ask to run a command. You see each one and say yes or no. A command runs as you and can reach all you can on that computer, so commands also have to be turned on there: bun connector setup.",
	"Its Activity lists all it did there. A file it changed can be put back from there for 30 days.",
]

const FoldersMessage = UiSchema.TaggedEnum({
	PickedMachine: { machine: Schema.String },
	PickedProject: { project: Schema.String },
	PickedWrites: { writes: Schema.String },
	Given: { machine: Schema.String, project: Schema.String },
	/** another rule for one it has; a value that is none takes it away */
	Changed: { machine: Schema.String, project: Schema.String, value: Schema.String },
	Settled: { given: Schema.Boolean, reason: Schema.NullOr(Schema.String) },
})

export const BotFolders = Html.component({
	name: "BotFolders",
	props: Schema.Struct({ bot: Schema.String, shared: Schema.Boolean, folders: MachineFolders }),
	model: Schema.Struct({
		/** the computer and the folder picked to give, each "" until one is */
		machine: Schema.String,
		project: Schema.String,
		writes: FolderWrites,
		saving: Schema.Boolean,
		error: Schema.NullOr(Schema.String),
	}),
	message: FoldersMessage,
	// a change on its way is not asked again by Back: the list is read as the board has it
	restore: (model) => ({ ...model, saving: false }),
	queries: {
		me: { query: GetMe, args: () => ({}) },
		machines: { query: Machines, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
		// the folders the computer picked keeps: the computer itself is asked
		setup: {
			query: MachineSetupOf,
			args: ({ model }) => (model.machine === "" ? undefined : { id: model.machine }),
		},
	},
}).make({
	init: () => ({ machine: "", project: "", writes: "no", saving: false, error: null }),
	update: ($, message) => {
		const change = (
			folder: Pick<MachineFolder, "machine" | "project">,
			writes: FolderWrites | null,
			given: boolean,
		) =>
			$.evolve({ saving: true, error: null }).run(
				EditHostedBot.make({
					id: $.props.bot,
					edit: { machineFolder: { ...folder, writes } },
				}).pipe(settledAs((reason) => FoldersMessage.Settled({ given, reason }))),
			)
		return FoldersMessage.match(message, {
			PickedMachine: ({ machine }) => $.evolve({ machine, project: "", error: null }),
			PickedProject: ({ project }) => $.evolve({ project, error: null }),
			PickedWrites: ({ writes }) =>
				Schema.is(FolderWrites)(writes) ? $.evolve({ writes }) : $.model,
			Given: ({ machine, project }) =>
				$.model.saving ? $.model : change({ machine, project }, $.model.writes, true),
			Changed: ({ machine, project, value }) =>
				$.model.saving
					? $.model
					: change({ machine, project }, Schema.is(FolderWrites)(value) ? value : null, false),
			Settled: ({ given, reason }) =>
				$.evolve({
					saving: false,
					error: reason,
					...(given && reason === null ? { machine: "", project: "", writes: "no" as const } : {}),
				}),
		})
	},
	view: (h, model) => {
		const { folders, shared } = h.props
		const me = Option.getOrUndefined(stillOpen(h.queries.me))?.email
		const listed = Option.getOrUndefined(stillOpen(h.queries.machines))
		if (listed === undefined || me === undefined) {
			return h.div.attrs({ hidden: "" })
		}
		const mine = listed.filter((each) => each.owner === me && each.revokedAt === null)
		const busy = model.saving ? "" : undefined
		// shared, it works in none: one it has can be taken away, and none is given
		const closed = model.saving || shared ? "" : undefined
		const named = (id: string) => mine.find((each) => each.id === id)
		const picked = named(model.machine)
		const projects = liveProjectsOf(h.queries.projects)
		const setup = Option.getOrUndefined(stillOpen(h.queries.setup))
		// one kept for a project's further repository is under its address, and is no project's own
		const offered =
			picked === undefined || setup?._tag !== "Stands"
				? undefined
				: setup.arrangement.folders.filter(
						({ project, fault }) =>
							fault === null &&
							projects.some(({ id }) => id === project.id) &&
							!folders.some((has) => has.machine === picked.id && has.project === project.id),
					)
		const chosen = offered?.find(({ project }) => project.id === model.project)
		return h.section
			.attrs({ "aria-label": "Folders on your computer", ...sx(styles.box) })
			.children(
				h.h3.attrs(sx(styles.title)).children("Folders on your computer"),
				h.p
					.attrs(sx(part.hint))
					.children(
						"It can work in folders on your own computer: read them, and change files or ask to run commands where you let it. It has none until you give it one.",
					),
				(folders.length > 0 || picked !== undefined) &&
					h.ul
						.attrs(sx(part.hint, styles.means))
						.children(MEANS.map((words) => h.li.key(words).children(words))),
				shared &&
					h.p
						.attrs(sx(part.hint))
						.children(
							"While it is shared with teammates it works in none, for you either. Stop sharing it to give it one.",
						),
				folders.length > 0 &&
					h.div.attrs(sx(settings.card, settings.afterHeading)).children(
						folders.map(({ machine, project, name, writes }) => {
							const on = named(machine)?.name ?? "a computer no longer connected"
							return (
								h.div
									.key(`${machine} ${project}`)
									// its pick is as wide as its longest rule: on a phone it goes under the words
									.attrs(sx(settings.row, settings.person))
									.children(
										h.div
											.attrs(sx(settings.rowText, settings.personText))
											.children(
												h.span.attrs(sx(settings.label, styles.name)).children(`${name} on ${on}`),
											),
										Select(h, { size: "sm", style: styles.writes })
											.attrs({ "aria-label": `What it may do in ${name} on ${on}`, disabled: busy })
											.value(writes)
											.on("change", ({ value }) =>
												FoldersMessage.Changed({ machine, project, value }),
											)
											.children(
												FolderWrites.literals.flatMap((each) =>
													// others can change what a shared one is told: it asks each time
													shared && each === "always"
														? []
														: [
																h.option
																	.key(each)
																	.attrs({
																		value: each,
																		selected: each === writes ? "" : undefined,
																	})
																	.children(WRITES[each]),
															],
												),
												h.option.key("off").attrs({ value: "" }).children("Take it away"),
											),
									)
							)
						}),
					),
				mine.length === 0
					? h.p
							.attrs(sx(part.hint))
							.children(
								"To give it a folder, ",
								h.a
									.attrs({ href: codeMachinesHref(), ...sx(settings.inlineLink) })
									.children("connect your computer"),
								" first.",
							)
					: folders.length < MACHINE_FOLDERS_MOST &&
							h.div
								.attrs({ role: "group", "aria-label": "Give it a folder", ...sx(styles.add) })
								.children(
									FormField(
										h,
										{ id: `bot-folder-machine-${h.props.bot}`, label: "Computer" },
										(attrs) =>
											Select(h, { size: "sm" })
												.attrs({ ...attrs, disabled: closed })
												.value(model.machine)
												.on("change", ({ value }) =>
													FoldersMessage.PickedMachine({ machine: value }),
												)
												.children(
													h.option.key("none").attrs({ value: "" }).children("Pick one"),
													mine.map((each) =>
														h.option
															.key(each.id)
															.attrs({
																value: each.id,
																selected: each.id === model.machine ? "" : undefined,
															})
															.children(each.online ? each.name : `${each.name} (offline)`),
													),
												),
									),
									offered !== undefined &&
										offered.length > 0 &&
										FormField(
											h,
											{ id: `bot-folder-project-${h.props.bot}`, label: "Folder of" },
											(attrs) =>
												Select(h, { size: "sm" })
													.attrs({ ...attrs, disabled: closed })
													.value(chosen?.project.id ?? "")
													.on("change", ({ value }) =>
														FoldersMessage.PickedProject({ project: value }),
													)
													.children(
														h.option.key("none").attrs({ value: "" }).children("Pick a project"),
														offered.map(({ project, path }) =>
															h.option
																.key(project.id)
																.attrs({
																	value: project.id,
																	selected: project.id === chosen?.project.id ? "" : undefined,
																})
																.children(`${project.title} (${path})`),
														),
													),
										),
									chosen !== undefined &&
										FormField(
											h,
											{ id: `bot-folder-writes-${h.props.bot}`, label: "What it may do" },
											(attrs) =>
												Select(h, { size: "sm" })
													.attrs({ ...attrs, disabled: closed })
													.value(model.writes)
													.on("change", ({ value }) =>
														FoldersMessage.PickedWrites({ writes: value }),
													)
													.children(
														FolderWrites.literals.map((each) =>
															h.option
																.key(each)
																.attrs({
																	value: each,
																	selected: each === model.writes ? "" : undefined,
																})
																.children(WRITES[each]),
														),
													),
										),
									// a pick shows as much of a path as it has room for: whole, before it is given
									picked !== undefined &&
										chosen !== undefined &&
										h.p
											.attrs(sx(part.hint, styles.path))
											.children(`${chosen.path} on ${picked.name}`),
									picked !== undefined &&
										chosen !== undefined &&
										Button(h, { size: "sm" })
											.attrs({ disabled: closed })
											.on(
												"click",
												FoldersMessage.Given({ machine: picked.id, project: chosen.project.id }),
											)
											.children("Give it this folder"),
								),
				picked !== undefined &&
					(AsyncResult.isFailure(h.queries.setup) || setup?._tag === "Refused"
						? h.p
								.attrs(sx(part.hint))
								.children(
									`${picked.name} could not be asked for its folders. It has to be online to give one.`,
								)
						: offered === undefined
							? h.p.attrs(sx(part.hint)).children(`Asking ${picked.name} for its folders…`)
							: offered.length === 0 &&
								h.p
									.attrs(sx(part.hint))
									.children(
										`${picked.name} keeps no other folder for a project here. Set one on `,
										h.a
											.attrs({ href: codeMachinesHref(), ...sx(settings.inlineLink) })
											.children("the Machines page"),
										" first.",
									)),
				model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
			)
	},
})
