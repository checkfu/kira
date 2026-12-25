import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import type { ArrangeChange } from "@kira/board/MachineArranging"
import { repoName } from "@kira/board/Projects"
import { GetMe, Machines } from "./Kira.ts"
import { mineOf } from "./CodeStart.ts"
import { FAULTS, isPath, PATH_WORDS } from "./MachineFolder.ts"
import { ArrangeMachine, MachineSetupOf } from "./MachineSetup.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

// A project's folder on each machine of its reader's, in the project's Settings. A Local
// session runs in it, so it is shown where the project is, and changed there: cloned for them where
// there is none, or the folder of a clone they already have. The machine keeps it (folders.json) and
// checks it is a clone of the project's repository; this only asks, and says what it answered.

const styles = stylex.create({
	box: { display: "flex", flexDirection: "column", gap: space.sm, minWidth: 0 },
	heading: { margin: 0, fontSize: font.sm, fontWeight: 600, color: color.fg },
	row: { display: "flex", flexDirection: "column", gap: space.xs, minWidth: 0 },
	line: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: space.sm },
	machine: { fontSize: font.sm, color: color.fg },
	path: { fontSize: font.sm, color: color.muted, overflowWrap: "anywhere" },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
	field: { flexGrow: 1, minWidth: 160 },
})

/** What is typed for a folder: nothing, or the path being written. */
const Editing = Schema.Union([
	Schema.TaggedStruct("Nothing", {}),
	Schema.TaggedStruct("Typing", { path: Schema.String }),
])
const NOTHING: typeof Editing.Type = { _tag: "Nothing" }

/** What the machine has been asked, and what it said: nothing, asked, or why it would not. */
const Came = Schema.Union([
	Schema.TaggedStruct("Nothing", {}),
	Schema.TaggedStruct("Asking", {}),
	Schema.TaggedStruct("Refused", { why: Schema.String }),
])

const NOTHING_CAME = { _tag: "Nothing" } as const

const FolderMessage = UiSchema.TaggedEnum({
	ClickedClone: {},
	ClickedHave: {},
	Typed: { text: Schema.String },
	Submitted: {},
	Canceled: {},
	Answered: { why: Schema.NullOr(Schema.String) },
})

/** One machine's folder for the project. */
const FolderOnMachine = Html.component({
	name: "FolderOnMachine",
	props: Schema.Struct({
		machine: Schema.String,
		name: Schema.String,
		online: Schema.Boolean,
		/** what the machine keeps the folder under: the project, or a further repository's own address */
		project: Schema.String,
		repo: Schema.String,
		/** the repository's name, where the project has several */
		of: Schema.NullOr(Schema.String),
	}),
	model: Schema.Struct({ editing: Editing, came: Came }),
	message: FolderMessage,
	queries: {
		// asked of the machine itself, so only one that is up
		setup: {
			query: MachineSetupOf,
			args: ({ props }) => (props.online ? { id: props.machine } : undefined),
		},
	},
	// a request that was out is not asked again by Back or a reload: nothing is on its way
	restore: (model) => ({
		...model,
		came: model.came._tag === "Asking" ? NOTHING_CAME : model.came,
	}),
}).make({
	init: () => ({ editing: NOTHING, came: NOTHING_CAME }),
	update: ($, message) => {
		const refused = (why: string) => $.evolve({ came: { _tag: "Refused", why } as const })
		const ask = (change: ArrangeChange) =>
			$.evolve({ came: { _tag: "Asking" } as const }).run(
				ArrangeMachine.make({ id: $.props.machine, change }).pipe(
					Command.match({
						onSuccess: (arranged) =>
							FolderMessage.Answered({
								why: arranged._tag === "Refused" ? FAULTS[arranged.why] : null,
							}),
						onFailure: (error: string) => FolderMessage.Answered({ why: error }),
					}),
				),
			)
		return FolderMessage.match(message, {
			ClickedClone: () => ask({ _tag: "Clone", project: $.props.project, repo: $.props.repo }),
			ClickedHave: () => {
				const kept = Option.getOrUndefined(stillOpen($.queries.setup))
				const path =
					kept?._tag === "Stands"
						? (kept.arrangement.folders.find((each) => each.project.id === $.props.project)?.path ??
							"")
						: ""
				return $.evolve({ editing: { _tag: "Typing", path } as const, came: NOTHING_CAME })
			},
			Typed: ({ text }) =>
				$.model.editing._tag === "Typing"
					? $.evolve({ editing: { _tag: "Typing", path: text } as const })
					: $.model,
			Submitted: () => {
				const { editing } = $.model
				if (editing._tag !== "Typing" || $.model.came._tag === "Asking") {
					return $.model
				}
				const path = editing.path.trim()
				return isPath(path)
					? ask({ _tag: "Folder", project: $.props.project, path, repo: $.props.repo })
					: refused(PATH_WORDS)
			},
			Canceled: () => $.evolve({ editing: NOTHING, came: NOTHING_CAME }),
			Answered: ({ why }) =>
				why === null ? $.evolve({ editing: NOTHING, came: NOTHING_CAME }) : refused(why),
		})
	},
	view: (h, model) => {
		const { machine, online, project, of } = h.props
		const name = of === null ? h.props.name : `${h.props.name}, ${of}`
		const arranged = Option.getOrUndefined(stillOpen(h.queries.setup))
		const kept =
			arranged?._tag === "Stands"
				? arranged.arrangement.folders.find((each) => each.project.id === project)
				: undefined
		const busy = model.came._tag === "Asking"
		return h.div
			.key(`${machine} ${project}`)
			.attrs({ role: "group", "aria-label": `Folder on ${name}`, ...sx(styles.row) })
			.children(
				h.div
					.attrs(sx(styles.line))
					.children(
						h.span.attrs(sx(styles.machine)).children(online ? name : `${name} (offline)`),
						!online
							? h.span.attrs(sx(styles.note)).children("Its folder shows when it is back.")
							: arranged === undefined
								? h.span.attrs(sx(styles.note)).children("Reading…")
								: arranged._tag !== "Stands"
									? h.span.attrs(sx(styles.note)).children("It could not be read.")
									: kept === undefined
										? h.span
												.attrs(sx(styles.note))
												.children(`No folder for it on ${h.props.name} yet.`)
										: h.span.attrs(sx(styles.path)).children(kept.path),
					),
				// what is wrong with the folder kept, where the machine says it is
				kept?.fault !== null &&
					kept?.fault !== undefined &&
					InlineNotice(h, { tone: "danger", text: FAULTS[kept.fault] }),
				model.came._tag === "Refused" && InlineNotice(h, { tone: "danger", text: model.came.why }),
				online && arranged?._tag === "Stands"
					? model.editing._tag === "Typing"
						? h.div.attrs(sx(styles.line)).children(
								Input(h, { size: "sm", style: styles.field })
									.attrs({
										"aria-label": `Folder on ${name}`,
										placeholder: "~/code/web",
										autocomplete: "off",
										spellcheck: "false",
									})
									.value(model.editing.path)
									.on("input", ({ value }) => FolderMessage.Typed({ text: value })),
								Button(h, { size: "sm", tone: "accent" })
									.attrs({ disabled: busy ? "" : undefined })
									.on("click", FolderMessage.Submitted())
									.children("Save"),
								Button(h, { size: "sm", emphasis: "ghost" })
									.on("click", FolderMessage.Canceled())
									.children("Cancel"),
							)
						: h.div.attrs(sx(styles.line)).children(
								kept === undefined &&
									Button(h, { size: "sm" })
										.attrs({
											"aria-label": `Clone it for me on ${name}`,
											disabled: busy ? "" : undefined,
										})
										.on("click", FolderMessage.ClickedClone())
										.children("Clone it for me"),
								Button(h, { size: "sm", emphasis: "ghost" })
									.attrs({
										"aria-label":
											kept === undefined
												? `I already have it on ${name}`
												: `Change the folder on ${name}`,
									})
									.on("click", FolderMessage.ClickedHave())
									.children(kept === undefined ? "I already have it" : "Change"),
							)
					: false,
			)
	},
})

/** The project's folder on each machine of the reader's: nothing for a project with no repository. */
export const CodeProjectFolders = Html.component({
	name: "CodeProjectFolders",
	props: Schema.Struct({
		project: Schema.String,
		/** its repositories' addresses, its first first */
		repos: Schema.Array(Schema.String),
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		machines: { query: Machines, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const { repos } = h.props
		const mine = mineOf(h.queries)
		return repos.length === 0 || mine.length === 0
			? h.div.attrs({ hidden: "" })
			: h.div
					.attrs({ role: "group", "aria-label": "Folders on your machines", ...sx(styles.box) })
					.children(
						h.h3.attrs(sx(styles.heading)).children("Folders on your machines"),
						h.p
							.attrs(sx(styles.note))
							.children(
								repos.length === 1
									? "A Local session of this project runs in its folder on the machine it starts on, and only there."
									: "A Local session of this project gets a copy of each repository, made from its folder on the machine it starts on.",
							),
						mine.flatMap((each) =>
							// one that is offline says so once, not for each repository
							(each.online ? repos : repos.slice(0, 1)).map((repo, at) =>
								FolderOnMachine(h, {
									key: `${each.id} ${repo}`,
									props: {
										machine: each.id,
										name: each.name,
										online: each.online,
										project: at === 0 ? h.props.project : repo,
										repo,
										of: repos.length === 1 || !each.online ? null : repoName(repo),
									},
								}),
							),
						),
					)
	},
})
