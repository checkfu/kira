import type { CodeSession } from "@kira/board/CodeSessions"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { harnessLabel, MachinesOnline } from "./Code.ts"
import { mayMove } from "./CodeRows.ts"
import {
	AgentNames,
	Agents,
	CodeGet,
	GetMe,
	liveProjectsOf,
	Machines,
	People,
	Projects,
} from "./Kira.ts"
import { projectHref } from "./routes.ts"
import { LineState, TerminalView } from "./Terminal.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { terminal } from "./terminal.stylex.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// A Code session on a person's machine: its terminal, as it is there. Its owner types in it;
// everyone else in the workspace watches.

/** A page as narrow as a phone. */
const NARROW = "@media (max-width: 639px)"

const styles = stylex.create({
	page: {
		display: "grid",
		gridTemplateRows: "auto minmax(0, 1fr)",
		// the terminal is as wide as the page, never the page as wide as the terminal
		gridTemplateColumns: "minmax(0, 1fr)",
		height: "100%",
		minHeight: 0,
	},
	header: {
		display: "flex",
		alignItems: "center",
		columnGap: space.md,
		// on a narrow page the title takes a line and who runs it the next
		flexWrap: { default: "nowrap", [NARROW]: "wrap" },
		height: { default: 44, [NARROW]: "auto" },
		paddingBlock: { default: 0, [NARROW]: space.sm },
		rowGap: space.xs,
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
		// the title keeps its width, up to half the line; the byline beside it is what shortens
		flexShrink: { default: 0, [NARROW]: 1 },
		maxInlineSize: { default: "50%", [NARROW]: "none" },
		flexBasis: { default: "auto", [NARROW]: "100%" },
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
	grow: { flexGrow: 1, display: { default: "block", [NARROW]: "none" } },
	byline: {
		// the byline gives way before the title does: it can be a long line once someone asked for the session
		flexShrink: 1,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		fontSize: font.meta,
		color: color.muted,
		whiteSpace: "nowrap",
	},
	person: { color: color.fg, fontWeight: 500 },
	asked: { color: "inherit", textDecorationLine: "underline", textUnderlineOffset: 2 },
	dot: {
		inlineSize: 7,
		blockSize: 7,
		borderRadius: "50%",
		flexShrink: 0,
		backgroundColor: color.muted,
	},
	dotLive: { backgroundColor: color.success },
	body: {
		minHeight: 0,
		minWidth: 0,
		display: "flex",
		flexDirection: "column",
		backgroundColor: terminal.ground,
	},
	terminal: {
		flexGrow: 1,
		minHeight: 0,
		minWidth: 0,
		paddingInline: space.md,
		paddingBlock: space.sm,
	},
	wait: {
		margin: "auto",
		maxInlineSize: 440,
		paddingInline: space.xl,
		textAlign: "center",
		fontSize: font.sm,
		lineHeight: 1.5,
		color: terminal.quiet,
	},
})

const TerminalPageMessage = UiSchema.TaggedEnum({
	LineChanged: { line: LineState },
})

/** What to say of the line, in a few words. */
const lineWords = (line: LineState | null, mine: boolean, machine: string) => {
	if (line === null) {
		return "connecting"
	}
	if (line.ended !== null) {
		return "ended"
	}
	if (!line.online) {
		return `${machine} is offline`
	}
	return mine && line.steer ? "live, yours to type in" : "live, watching"
}

export const CodeTerminalPage = Html.component({
	name: "CodeTerminalPage",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		line: Schema.NullOr(LineState),
		/** whether this page has shown the terminal live: then its last screen stays when it ends */
		live: Schema.Boolean,
	}),
	message: TerminalPageMessage,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		detail: { query: CodeGet, args: ({ props }) => ({ id: props.id }) },
		machines: { query: Machines, args: () => ({}) },
		online: { query: MachinesOnline, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
		agents: { query: Agents, args: () => ({}) },
		// every member's agents, by name: a watcher reads which agent asked too
		named: { query: AgentNames, args: () => ({}) },
	},
}).make({
	init: () => ({ line: null, live: false }),
	update: ($, message) =>
		TerminalPageMessage.match(message, {
			LineChanged: ({ line }) =>
				$.evolve({ line, live: $.model.live || (line.online && line.ended === null) }),
		}),
	head: ($) => {
		const title = Option.getOrUndefined(AsyncResult.value($.queries.detail))?.session.title ?? ""
		return [Head.title(title === "" ? "Code" : title)]
	},
	view: (h, model) => {
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))
		const card: CodeSession | undefined = Option.getOrUndefined(
			AsyncResult.value(h.queries.detail),
		)?.session
		const machine = Option.getOrElse(AsyncResult.value(h.queries.machines), () => []).find(
			(each) => each.id === card?.machine,
		)
		const online = Option.getOrElse(
			AsyncResult.value(h.queries.online),
			(): ReadonlyArray<string> => [],
		)
		const owner = Option.getOrElse(AsyncResult.value(h.queries.people), () => []).find(
			(each) => each.email === card?.owner,
		)
		const project =
			card?.project === null || card === undefined
				? undefined
				: liveProjectsOf(h.queries.projects).find((p) => p.id === card.project)
		const mine = card !== undefined && card.owner === me?.email
		const life = card?.life
		// the agent that asked for it, when one did: the first line of its history is by that agent
		const first = Option.getOrUndefined(AsyncResult.value(h.queries.detail))?.history.find(
			(line) => line.field === "created",
		)
		const asked =
			first === undefined || first.kind !== "agent"
				? undefined
				: (Option.getOrElse(AsyncResult.value(h.queries.named), () => []).find(
						(agent) => agent.id === first.by,
					)?.client ??
					Option.getOrElse(AsyncResult.value(h.queries.agents), () => []).find(
						(agent) => agent.id === first.by,
					)?.client ??
					"an agent")
		const from = Option.getOrUndefined(AsyncResult.value(h.queries.detail))?.asked ?? null
		const machineName = machine?.name ?? "its machine"
		const up = model.line?.online ?? (machine !== undefined && online.includes(machine.id))
		const person =
			card === undefined ? "" : mine ? (me?.name ?? "You") : (owner?.name ?? card.owner)
		return h.div.attrs(sx(styles.page)).children(
			h.header.attrs(sx(styles.header)).children(
				h.h1.attrs(sx(styles.title)).children(card === undefined ? "Session" : card.title),
				project !== undefined &&
					h.a
						.attrs({ href: projectHref(project.id), ...sx(styles.chip) })
						.children(FrameIcon(h, "target", 12), project.title),
				h.span.attrs(sx(styles.grow)),
				card !== undefined &&
					h.span.attrs(sx(styles.byline)).children(
						h.span.attrs(sx(styles.person)).children(person),
						// "Ada, asked by Bea in # general through Claude, on Studio": the member who asked the agent, when one did
						from !== null && ", asked by ",
						from !== null &&
							(from.path === null
								? from.words
								: h.a.attrs({ href: from.path, ...sx(styles.asked) }).children(from.words)),
						`${asked === undefined ? "" : from === null ? `, asked by ${asked},` : ` through ${asked},`} on ${machineName}, ${life !== undefined && !mayMove(life) ? "ended" : lineWords(model.line, mine, machineName)}`,
					),
				card !== undefined &&
					h.span
						.attrs(sx(styles.chip))
						.children(
							h.span.attrs(sx(styles.dot, up && styles.dotLive)),
							harnessLabel(card.harness),
						),
			),
			h.div.attrs(sx(styles.body)).children(
				card !== undefined && life?._tag === "NotStarted"
					? // its machine could not start it: there was never a terminal
						h.p
							.attrs({ role: "status", ...sx(styles.wait) })
							.children(
								`${
									life.why === "tool_missing"
										? `${harnessLabel(card.harness)} is not installed on ${machineName}, or the connector there cannot find it.`
										: life.why === "folder_missing"
											? `The folder this session was to start in is not there on ${machineName}.`
											: `${harnessLabel(card.harness)} could not start on ${machineName}.`
								} The Kira connector's output on that machine says more. Fix it there, then start a new session.`,
							)
					: card !== undefined && life?._tag === "Starting"
						? h.p
								.attrs({ role: "status", ...sx(styles.wait) })
								.children(
									up
										? `Starting ${harnessLabel(card.harness)} on ${machineName}…`
										: `${machineName} is offline. This session starts when it is back: run the Kira connector there.`,
								)
						: card !== undefined &&
							  (life?._tag === "Ended" || (model.line !== null && model.line.ended !== null)) &&
							  !model.live
							? // it ended before this page saw it: there is no screen to show, so say so
								h.p
									.attrs({ role: "status", ...sx(styles.wait) })
									.children(
										`This session ended. Its terminal closed with it on ${machineName}; Kira keeps nothing a terminal showed.`,
									)
							: card !== undefined &&
								TerminalView(h)
									.key(card.id)
									.attrs({
										"aria-label": `Terminal of ${card.title}`,
										...sx(styles.terminal),
									})
									.session(card.id)
									.on("line", (line) => TerminalPageMessage.LineChanged({ line })),
			),
		)
	},
})
