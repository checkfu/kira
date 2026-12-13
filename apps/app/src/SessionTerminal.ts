import { startFailedWords } from "@kira/board/CodeSessions"
import type { CodeSession } from "@kira/board/CodeSessions"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { harnessLabel } from "./Code.ts"
import { CodeGet, Machines } from "./Kira.ts"
import { machineHref } from "./routes.ts"
import { LineState, TerminalView } from "./Terminal.ts"
import { terminal } from "./terminal.stylex.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// The body of a Code session that runs on a machine: its terminal, as it is there, inside the
// session page's own frame. Its owner types in it; everyone else in the workspace watches. What
// it says before there is a terminal, and after, is said as the page says such things of a
// session on the agents' host.

const spin = stylex.keyframes({ to: { transform: "rotate(360deg)" } })

const styles = stylex.create({
	// the page's content column, with the page's paddings
	body: {
		flexGrow: 1,
		minHeight: 0,
		minWidth: 0,
		display: "flex",
		flexDirection: "column",
		paddingInline: space.xl,
		paddingBlock: space.lg,
		boxSizing: "border-box",
	},
	// the terminal's surface: a card of the page, dark in both themes as its programs expect
	surface: {
		flexGrow: 1,
		minHeight: 0,
		minWidth: 0,
		display: "flex",
		flexDirection: "column",
		overflow: "hidden",
		borderRadius: 8,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: terminal.ground,
	},
	terminal: {
		flexGrow: 1,
		minHeight: 0,
		minWidth: 0,
		paddingInline: space.md,
		paddingBlock: space.sm,
	},
	// what is said in place of a terminal: where the conversation's own notes sit
	words: {
		display: "flex",
		flexDirection: "column",
		gap: space.md,
		maxInlineSize: 760,
		marginInline: "auto",
		inlineSize: "100%",
		paddingInline: space.xl,
		paddingBlock: space.xxl,
		boxSizing: "border-box",
	},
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
		flexShrink: 0,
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
	note: { margin: 0, fontSize: font.sm, color: color.muted, lineHeight: 1.5 },
	// a path is long and has no spaces: it breaks anywhere, never the page
	path: { overflowWrap: "anywhere" },
	above: { marginBlockEnd: space.sm },
	// one quiet chip, as the page's other chips are
	where: {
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
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	dot: {
		inlineSize: 7,
		blockSize: 7,
		borderRadius: "50%",
		flexShrink: 0,
		backgroundColor: color.muted,
	},
	up: { backgroundColor: color.success },
})

/** Where a session on a machine runs, in its header: the machine's name, and whether it is up. */
export const RunsOnMachine = Html.component({
	name: "RunsOnMachine",
	props: Schema.Struct({ machine: Schema.String }),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: { machines: { query: Machines, args: () => ({}) } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const machine = Option.getOrElse(AsyncResult.value(h.queries.machines), () => []).find(
			(each) => each.id === h.props.machine,
		)
		// a machine since disconnected is not listed: its sessions still say they ran on one
		const name = machine?.name ?? "A machine"
		const online = machine?.online === true
		return h.a
			.attrs({
				href: machineHref(h.props.machine),
				"aria-label": `Runs on ${name}, ${online ? "online" : "offline"}`,
				...sx(styles.where),
			})
			.children(
				h.span.attrs({ "aria-hidden": "true", ...sx(styles.dot, online && styles.up) }),
				name,
			)
	},
})

const SessionTerminalMessage = UiSchema.TaggedEnum({
	LineChanged: { line: LineState },
})

type Place = CodeSession["place"]

/**
 * Where on its machine a session works, in a sentence: while it goes, and once it is over.
 * Nothing for one whose machine has not said (a connector from before places).
 */
export const placeWords = (place: Place, machine: string, over: boolean): string | null => {
	if (place === null) {
		return null
	}
	switch (place._tag) {
		case "Folder": {
			return over
				? `It worked in ${place.path} on ${machine}. What it changed is there.`
				: `It works in ${place.path} on ${machine}, beside anything else at work in that folder.`
		}
		case "Worktree": {
			return over
				? `Its work is kept on ${machine}, on branch ${place.branch}, in ${place.path}`
				: `It works on branch ${place.branch}, in a worktree of its own on ${machine}: ${place.path}`
		}
		case "Cleared": {
			return `It changed nothing, so its worktree and its branch ${place.branch} were removed from ${machine}.`
		}
	}
}

/** What the page says under a session that ended with its terminal. */
export const machineEndedWords = (place: Place): string => {
	switch (place?._tag) {
		case "Worktree": {
			return `This session ended with its terminal. Its work is kept on its machine, on branch ${place.branch}. `
		}
		case "Cleared": {
			return "This session ended with its terminal, having changed nothing. "
		}
		case "Folder":
		case undefined: {
			return "This session ended with its terminal. What it changed is in its folder on its machine. "
		}
	}
}

/** What a machine's session shows where one on the host shows its conversation. */
export const SessionTerminal = Html.component({
	name: "SessionTerminal",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		line: Schema.NullOr(LineState),
		/** whether this page has shown the terminal live: then its last screen stays when it ends */
		live: Schema.Boolean,
	}),
	message: SessionTerminalMessage,
	queries: {
		detail: { query: CodeGet, args: ({ props }) => ({ id: props.id }) },
		machines: { query: Machines, args: () => ({}) },
	},
}).make({
	init: () => ({ line: null, live: false }),
	update: ($, message) =>
		SessionTerminalMessage.match(message, {
			LineChanged: ({ line }) =>
				$.evolve({ line, live: $.model.live || (line.online && line.ended === null) }),
		}),
	view: (h, model) => {
		const card: CodeSession | undefined = Option.getOrUndefined(
			AsyncResult.value(h.queries.detail),
		)?.session
		if (card === undefined) {
			return h.div.attrs(sx(styles.words))
		}
		const machine = Option.getOrElse(AsyncResult.value(h.queries.machines), () => []).find(
			(each) => each.id === card.machine,
		)
		const life = card.life
		const machineName = machine?.name ?? "its machine"
		const tool = harnessLabel(card.harness)
		const up = model.line?.online ?? machine?.online === true
		const where = placeWords(
			card.place,
			machineName,
			life._tag === "Closed" || (model.line !== null && model.line.ended !== null),
		)
		if (life._tag === "NotStarted") {
			// its machine could not start it: there was never a terminal
			return h.div.attrs(sx(styles.words)).children(
				InlineNotice(h, {
					tone: "danger",
					text: startFailedWords(life.why, { tool, machine: machineName }),
				}),
			)
		}
		if (life._tag === "Starting") {
			return h.div.attrs(sx(styles.words)).children(
				up
					? h.p
							.attrs({
								role: "status",
								"aria-label": "Starting the agent",
								...sx(styles.starting),
							})
							.children(h.span.attrs(sx(styles.spinner)), `Starting ${tool} on ${machineName}…`)
					: h.p
							.attrs({ role: "status", ...sx(styles.note) })
							.children(
								`${machineName} is offline. This session starts when it is back: run the Kira connector there.`,
							),
			)
		}
		if (
			(life._tag === "Closed" || (model.line !== null && model.line.ended !== null)) &&
			!model.live
		) {
			// it ended before this page saw it: there is no screen to show, so say so
			return h.div
				.attrs(sx(styles.words))
				.children(
					h.p
						.attrs({ role: "status", ...sx(styles.note) })
						.children(
							`Its terminal closed with it on ${machineName}. Kira keeps nothing a terminal showed.`,
						),
					where !== null && h.p.attrs(sx(styles.note, styles.path)).children(where),
				)
		}
		return h.div.attrs(sx(styles.body)).children(
			where !== null && h.p.attrs(sx(styles.note, styles.path, styles.above)).children(where),
			h.div.attrs(sx(styles.surface)).children(
				TerminalView(h)
					.key(card.id)
					.attrs({ "aria-label": `Terminal of ${card.title}`, ...sx(styles.terminal) })
					.session(card.id)
					.on("line", (line) => SessionTerminalMessage.LineChanged({ line })),
			),
		)
	},
})
