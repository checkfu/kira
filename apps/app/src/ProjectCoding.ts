import { appNameOf } from "@kira/board/Connections"
import type { Project } from "@kira/board/Projects"
import { reposOf } from "@kira/board/ProjectRepos"
import { hostedUse } from "@kira/board/ProjectTools"
import { promptsHeld } from "@kira/board/SavedPrompts"
import { toolServersIn } from "@kira/board/ToolServers"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { ConnectionsOf, ProjectGet } from "./Kira.ts"
import { plural } from "./Plural.ts"
import { ProjectBase } from "./ProjectBase.ts"
import { ProjectPrompts } from "./ProjectPrompts.ts"
import { ProjectRepos } from "./ProjectRepos.ts"
import { ProjectSetup } from "./ProjectSetup.ts"
import { ProjectSpend } from "./ProjectSpend.ts"
import { ProjectTools } from "./ProjectTools.ts"
import { limitWords } from "./SpendWords.ts"
import { stillOpen } from "./StillOpen.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { effortName } from "./ui/uicontext/components/domain/AgentDefault.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { touch } from "./ui/uicontext/components/Touch.ts"

// What a project's coding sessions start with, on the project's page and on Code's own: put away behind one line that
// says what is set, since a project is opened for its work far more often than to change these. What
// waits for someone's yes is said while it is put away. The settings stay on the page, hidden, so what
// was being written in one is there when it is opened again.

/** What the settings hold, in a line; none where all are as they come. */
const heldIn = (project: Project): ReadonlyArray<string> => {
	const prompts = promptsHeld(project.prompts)
	const saved = prompts._tag === "Held" ? prompts.prompts.length : 0
	const others = reposOf(project).slice(1).length
	const servers = toolServersIn(project.tool_servers).length
	const scripts = [project.setup_script, project.run_script, project.archive_script].filter(
		(script) => (script ?? null) !== null,
	).length
	return [
		(project.base_branch ?? null) !== null && `starts from ${project.base_branch}`,
		others > 0 && plural(others, "other repository", "other repositories"),
		saved > 0 && plural(saved, "saved prompt"),
		servers > 0 && plural(servers, "tool server"),
		scripts > 0 && plural(scripts, "script"),
		(project.copy_files ?? null) !== null && "files to copy",
		(project.checkout_paths ?? null) !== null && "some folders only",
		project.delete_branch === true && "branches deleted once archived",
		typeof project.spend_limit === "number" && `up to ${limitWords(project.spend_limit)} each`,
		(project.effort ?? null) !== null && `effort: ${effortName[project.effort ?? "default"]}`,
	].flatMap((words) => (words === false ? [] : [words]))
}

const connectionsIn = (project: Project): ReadonlyArray<string> =>
	toolServersIn(project.tool_servers).flatMap((server) =>
		server._tag === "Connection" && server.on ? [server.connection] : [],
	)

const Message = UiSchema.TaggedEnum({ Toggled: {} })

const styles = stylex.create({
	box: {
		display: "flex",
		flexDirection: "column",
		gap: 10,
		padding: 16,
		borderRadius: 10,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
	},
	heading: { margin: 0, fontSize: font.base, fontWeight: 600 },
	fold: {
		display: "flex",
		alignItems: "center",
		justifyContent: "space-between",
		width: "100%",
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		color: color.fg,
		font: "inherit",
		textAlign: "start",
		cursor: "pointer",
	},
	chevron: { display: "flex", color: color.muted },
	shut: { transform: "rotate(-90deg)" },
	note: { margin: 0, fontSize: font.sm, color: color.muted, overflowWrap: "anywhere" },
	waits: { margin: 0, fontSize: font.sm, color: color.fg, overflowWrap: "anywhere" },
	settings: { flexDirection: "column", gap: 16, minWidth: 0 },
	shown: { display: "flex" },
	away: { display: "none" },
})

export const ProjectCoding = Html.component({
	name: "ProjectCoding",
	props: Schema.Struct({ project: Schema.String, archived: Schema.Boolean }),
	model: Schema.Struct({ open: Schema.Boolean }),
	message: Message,
	queries: {
		detail: { query: ProjectGet, args: ({ props }) => ({ id: props.project }) },
		// asked only for a project that gives its sessions one
		connections: {
			query: ConnectionsOf,
			args: ({ queries }) =>
				Option.exists(stillOpen(queries.detail), ({ project }) => connectionsIn(project).length > 0)
					? {}
					: undefined,
		},
	},
}).make({
	init: () => ({ open: false }),
	update: ($, message) =>
		Message.match(message, { Toggled: () => $.evolve({ open: !$.model.open }) }),
	view: (h, { open }) => {
		const project = Option.getOrUndefined(stillOpen(h.queries.detail))?.project
		if (project === undefined) {
			return h.div
		}
		const held = heldIn(project)
		// read, not set: with nothing set there is nothing in it to read
		if (h.props.archived && held.length === 0) {
			return h.div
		}
		const given = connectionsIn(project)
		const waiting = h.props.archived
			? []
			: Option.getOrElse(stillOpen(h.queries.connections), () => []).filter(
					(each) => given.includes(each.id) && hostedUse(project, each) === "waiting",
				)
		const props = { project: project.id, archived: h.props.archived }
		return h.section.attrs({ "aria-labelledby": "coding-heading", ...sx(styles.box) }).children(
			h.h2.attrs(sx(styles.heading)).children(
				h.button
					.attrs({
						type: "button",
						id: "coding-heading",
						"aria-expanded": open ? "true" : "false",
						"aria-controls": "coding-settings",
						...sx(touch.target, styles.fold),
					})
					.on("click", Message.Toggled())
					.children(
						"Coding sessions",
						h.span
							.attrs({ "aria-hidden": "true", ...sx(styles.chevron, !open && styles.shut) })
							.children(FrameIcon(h, "chevronDown", 14)),
					),
			),
			!open &&
				h.p
					.attrs(sx(styles.note))
					.children(
						held.length === 0
							? "What each one starts with: its branch, repositories, tools, scripts, saved prompts and spending limit. None is set, and none has to be."
							: `Set for each one: ${held.join(", ")}.`,
					),
			!open &&
				waiting.map((each) =>
					h.p
						.key(each.id)
						.attrs(sx(styles.waits))
						.children(`${appNameOf(each)} waits to be allowed in cloud sessions.`),
				),
			h.div
				.attrs({
					id: "coding-settings",
					hidden: open ? undefined : "",
					...sx(styles.settings, open ? styles.shown : styles.away),
				})
				.children(
					ProjectBase(h, { key: `base:${project.id}`, props }),
					ProjectRepos(h, { key: `repos:${project.id}`, props }),
					ProjectPrompts(h, { key: `prompts:${project.id}`, props }),
					ProjectTools(h, { key: `tools:${project.id}`, props }),
					ProjectSetup(h, { key: `setup:${project.id}`, props }),
					ProjectSpend(h, { key: `spend:${project.id}`, props }),
				),
		)
	},
})
