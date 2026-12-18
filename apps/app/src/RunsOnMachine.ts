import type { CodeSession } from "@kira/board/CodeSessions"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Html } from "effect/ui/html"
import { factLink, factWords } from "./HeaderFacts.ts"
import { Machines } from "./Kira.ts"
import { machineHref } from "./routes.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

// Where a session on a machine runs, as its page says it: the machine's name and whether it is up
// (in the header), and what is said under a session on one that is over.

const styles = stylex.create({
	// one quiet chip, as the page's other chips are
	dot: {
		inlineSize: 7,
		blockSize: 7,
		borderRadius: "50%",
		flexShrink: 0,
		backgroundColor: color.muted,
	},
	up: { backgroundColor: color.success },
})

/**
 * Where a session on a machine runs, in its header, in one chip: that it is Local, what runs it (an
 * agent's name), and the machine's name, with whether the machine is up.
 */
export const RunsOnMachine = Html.component({
	name: "RunsOnMachine",
	props: Schema.Struct({ machine: Schema.String, what: Schema.String }),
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
				// the dot's phrase on hover, as every status dot has one
				title: `${name} is ${online ? "online" : "offline"}`,
				// one of the header's facts, in their one look: the dot where the others have an icon
				...sx(...factLink()),
			})
			.children(
				h.span.attrs({ "aria-hidden": "true", ...sx(styles.dot, online && styles.up) }),
				h.span.attrs(sx(factWords)).children(`Local · ${h.props.what} · ${name}`),
			)
	},
})

type Place = CodeSession["place"]

/**
 * What the page says under a session on a machine that is over, of where its work is. `pushable`:
 * its work is on a branch of its own with something changed, which the page names above; then this
 * says where the way to push it is, not the branch again.
 */
export const machineEndedWords = (place: Place, pushable = false): string => {
	switch (place?._tag) {
		case "Worktree": {
			return pushable
				? "This session ended. Changes says how to push its work and open a pull request. "
				: `This session ended. Its work is kept on its machine, on branch ${place.branch}. `
		}
		case "Cleared": {
			return place.saved === true
				? "This session ended. Its work is saved on its machine. "
				: "This session ended, having changed nothing. "
		}
		case "Folder":
		case undefined: {
			return "This session ended. What it changed is in its folder on its machine. "
		}
	}
}
