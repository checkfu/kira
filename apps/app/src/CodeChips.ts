import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { harnessLabel, MachinesOnline } from "./Code.ts"
import { Machines, TeamCodeSessions } from "./Kira.ts"
import { codeSessionHref, machineHref } from "./routes.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font, weight } from "./ui/uicontext/components/tokens.stylex.ts"

// A Code session's or a machine's address written in a message draws as a chip: its name, and how
// it stands right now. So a thread can point at a session and everyone sees whether it is working,
// waiting on its person, or over, without opening it.

const styles = stylex.create({
	chip: {
		display: "inline-flex",
		alignItems: "center",
		gap: 6,
		maxInlineSize: "100%",
		paddingInline: 6,
		paddingBlock: 1,
		borderRadius: 6,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: { default: color.raised, ":hover": color.hover },
		color: color.fg,
		fontSize: font.sm,
		fontWeight: weight.medium,
		textDecoration: "none",
		verticalAlign: "baseline",
	},
	name: { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: 0 },
	state: { color: color.muted, fontWeight: weight.regular, whiteSpace: "nowrap" },
	dot: { inlineSize: 7, blockSize: 7, borderRadius: "50%", flexShrink: 0 },
	quiet: { backgroundColor: color.muted },
	live: { backgroundColor: color.success },
	asks: { backgroundColor: color.warning },
})

/** What an address in a message points at. */
export type CodeRun =
	| { readonly _tag: "Text"; readonly text: string }
	| { readonly _tag: "Session"; readonly id: string; readonly text: string }
	| { readonly _tag: "Machine"; readonly id: string; readonly text: string }

// with or without the site before it, and never in the middle of a longer address
const ADDRESS =
	/(?<![\w/#-])(?:https?:\/\/[\w.:-]+)?\/code\/(?:(code_[0-9a-z_]{1,190})|machines#(machine_[0-9a-f]{32}))(?![\w-])/gu

/** The text split into plain runs and the Code addresses in it, in order. */
export const codeRuns = (text: string): ReadonlyArray<CodeRun> => {
	const runs: Array<CodeRun> = []
	let at = 0
	for (const match of text.matchAll(ADDRESS)) {
		if (match.index > at) {
			runs.push({ _tag: "Text", text: text.slice(at, match.index) })
		}
		const [whole, session, machine] = match
		runs.push(
			session === undefined
				? { _tag: "Machine", id: machine ?? "", text: whole }
				: { _tag: "Session", id: session, text: whole },
		)
		at = match.index + whole.length
	}
	if (at < text.length) {
		runs.push({ _tag: "Text", text: text.slice(at) })
	}
	return runs
}

const STATE_WORDS = {
	working: "working",
	waiting: "needs its person",
	idle: "idle",
	ended: "ended",
} as const

/** One chip: a session, or a machine. It reads what the Code screens read, so it costs no call of its own. */
export const CodeChip = Html.component({
	name: "CodeChip",
	props: Schema.Struct({ kind: Schema.Literals(["Session", "Machine"]), id: Schema.String }),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		sessions: { query: TeamCodeSessions, args: () => ({}) },
		machines: { query: Machines, args: () => ({}) },
		online: { query: MachinesOnline, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const machines = Option.getOrElse(AsyncResult.value(h.queries.machines), () => [])
		if (h.props.kind === "Machine") {
			const machine = machines.find((each) => each.id === h.props.id)
			const up = Option.getOrElse(
				AsyncResult.value(h.queries.online),
				(): ReadonlyArray<string> => [],
			).includes(h.props.id)
			return h.a.attrs({ href: machineHref(h.props.id), ...sx(styles.chip) }).children(
				h.span.attrs({
					"aria-hidden": "true",
					...sx(styles.dot, up ? styles.live : styles.quiet),
				}),
				h.span.attrs(sx(styles.name)).children(machine?.name ?? "A machine"),
				h.span
					.attrs(sx(styles.state))
					.children(machine === undefined ? "not connected" : up ? "online" : "offline"),
			)
		}
		const session = Option.getOrElse(AsyncResult.value(h.queries.sessions), () => []).find(
			(each) => each.id === h.props.id,
		)
		const state = session?.state ?? null
		const where = machines.find((each) => each.id === session?.machine)?.name
		return h.a.attrs({ href: codeSessionHref(h.props.id), ...sx(styles.chip) }).children(
			h.span.attrs({
				"aria-hidden": "true",
				...sx(
					styles.dot,
					state === "working" ? styles.live : state === "waiting" ? styles.asks : styles.quiet,
				),
			}),
			h.span.attrs(sx(styles.name)).children(session?.title || "A Code session"),
			h.span
				.attrs(sx(styles.state))
				.children(
					session === undefined
						? ""
						: [
								state === null ? harnessLabel(session.harness) : STATE_WORDS[state],
								where === undefined ? null : `on ${where}`,
							]
								.filter((word) => typeof word === "string" && word !== "")
								.join(" "),
				),
		)
	},
})

/**
 * The text, with each Code address in it a chip. `plain` draws the runs between them; `key`
 * tells the chips of one text apart from another's.
 */
export const withCodeChips = <M>(
	h: Html.H<M>,
	text: string,
	key: string,
	plain: (text: string) => ReadonlyArray<View.Input<M, unknown>>,
): ReadonlyArray<View.Input<M, unknown>> =>
	codeRuns(text).flatMap((run, index): ReadonlyArray<View.Input<M, unknown>> =>
		run._tag === "Text"
			? plain(run.text)
			: [CodeChip(h, { key: `${key}:${index}`, props: { kind: run._tag, id: run.id } })],
	)
