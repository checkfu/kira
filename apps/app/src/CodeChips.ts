import type { PullRequest } from "@kira/board/PullRequests"
import { pullsShown, repoOfPull } from "./CodeLanding.ts"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { standingIn } from "@kira/board/CodeSessions"
import { lifeWords } from "./CodeRows.ts"
import { pullStanding } from "./IssuePullRequests.ts"
import { CodeGet, Machines, TeamCodeSessions } from "./Kira.ts"
import { codeSessionHref, machineHref } from "./routes.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { color, font, weight } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

// A Code session's or a machine's address written in a message draws as a chip: its name, and how
// it stands right now. So a thread can point at a session and everyone sees whether it is working,
// waiting on its person, or over, without opening it.

const styles = stylex.create({
	chips: { display: "inline-flex", flexWrap: "wrap", gap: 6, maxInlineSize: "100%" },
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
const codeRuns = (text: string): ReadonlyArray<CodeRun> => {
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

/** One chip: a session, or a machine. It reads what the Code screens read, so it costs no call of its own. */
export const CodeChip = Html.component({
	name: "CodeChip",
	props: Schema.Struct({ kind: Schema.Literals(["Session", "Machine"]), id: Schema.String }),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		sessions: { query: TeamCodeSessions, args: () => ({}) },
		machines: { query: Machines, args: () => ({}) },
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const machines = Option.getOrElse(stillOpen(h.queries.machines), () => [])
		if (h.props.kind === "Machine") {
			const machine = machines.find((each) => each.id === h.props.id)
			const up = machine?.online === true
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
		const session = Option.getOrElse(stillOpen(h.queries.sessions), () => []).find(
			(each) => each.id === h.props.id,
		)
		const life = session?.life
		// on a machine or on the agents' host: how its agent stands while it runs
		const standing = life === undefined ? null : standingIn(life)
		const where = machines.find((each) => each.id === session?.machine)?.name
		return h.a.attrs({ href: codeSessionHref(h.props.id), ...sx(styles.chip) }).children(
			h.span.attrs({
				"aria-hidden": "true",
				...sx(
					styles.dot,
					standing === "working"
						? styles.live
						: standing === "waiting"
							? styles.asks
							: styles.quiet,
				),
			}),
			h.span.attrs(sx(styles.name)).children(session?.title || "A Code session"),
			h.span.attrs(sx(styles.state)).children(
				session === undefined
					? ""
					: [
							// its person has all their runs going: as its row and its page say it
							session.waitsForSlot === true ? "queued" : lifeWords(session.life, session.endedWhy),
							where === undefined ? null : `on ${where}`,
						]
							.filter((word) => typeof word === "string" && word !== "")
							.join(" "),
			),
		)
	},
})

/**
 * A session's newest pull request, as a chip that links out to the code host: its number and
 * how it and its checks stand; one for each of its repositories where it has several. Nothing before
 * its branch has one. Its title is outside words, so it is left to the code host's page.
 */
export const SessionPullChip = Html.component({
	name: "SessionPullChip",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: { detail: { query: CodeGet, args: ({ props }) => ({ id: props.id }) } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const detail = Option.getOrUndefined(stillOpen(h.queries.detail))
		const pulls = pullsShown(detail?.session, detail?.pullRequests ?? [])
		const chip = (pull: PullRequest) => {
			const name = pulls.length > 1 ? repoOfPull(detail?.session, pull) : null
			return h.a
				.key(pull.id)
				.attrs({
					href: pull.url,
					target: "_blank",
					rel: "noopener noreferrer",
					title: `${pull.repo}#${pull.number}, on GitHub`,
					"aria-label": `Pull request #${pull.number}${name === null ? "" : ` in ${name}`}, ${pullStanding(pull)}`,
					...sx(styles.chip),
				})
				.children(
					FrameIcon(h, "branch", 12),
					h.span
						.attrs(sx(styles.name))
						.children(`${name === null ? "" : `${name} `}#${pull.number}`),
					h.span.attrs(sx(styles.state)).children(pullStanding(pull)),
				)
		}
		return pulls.length === 0
			? h.span.attrs({ hidden: "" })
			: h.span.attrs(sx(styles.chips)).children(pulls.map(chip))
	},
})

/**
 * The text, with each Code address in it a chip. `plain` draws the runs between them; `key`
 * tells the chips of one text apart from another's.
 */
export const withCodeChips = <M, P extends View.Input<M, unknown>>(
	h: Html.H<M>,
	text: string,
	key: string,
	plain: (text: string) => ReadonlyArray<P>,
) =>
	codeRuns(text).flatMap((run, index): ReadonlyArray<P | ReturnType<typeof CodeChip<M>>> =>
		run._tag === "Text"
			? plain(run.text)
			: [CodeChip(h, { key: `${key}:${index}`, props: { kind: run._tag, id: run.id } })],
	)
