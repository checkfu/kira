import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { CopyButton } from "./CopyButton.ts"
import { formatNumber, middleTruncate } from "./domain/Format.ts"
import { sx } from "./Sx.ts"
import { color, font, motion, space, corner, elevation } from "./tokens.stylex.ts"
import { DiffStat, sumChanges } from "./DiffStat.ts"
import { formatElapsed, Spinner } from "./ToolCallGroup.ts"

// K-TURN-FOOTER: the line under an agent's turn. How long it worked and when it finished, the tokens
// and what they cost, a Copy for the answer, and a chip for each file it changed ("client.ts +12 −4"),
// with the rest folded into "+9 more". While the turn runs the line says so and counts up. Chips are
// buttons when the app can open a file; the numbers never truncate, the file names lose their middle.
//
//   TurnFooter(h, { key: turn.id, elapsed: 70_000, at: turn.endedAt, timeZone, tokens: 18_600, cost: 0.42,
//     files, copy: answer, openedFile: (path) => Msg.OpenedTurnFile({ path }) })

export interface TurnFooterFile {
	readonly path: string
	readonly additions: number
	readonly deletions: number
}

export interface TurnFooterOptions<M> {
	/** names the footer's Copy button among others on the page */
	readonly key: string
	/** milliseconds the turn ran, or has run so far */
	readonly elapsed: number
	/** when it finished, as an ISO time; left out while it runs */
	readonly at?: string | undefined
	readonly state?: "running" | "done" | "stopped" | "failed"
	readonly timeZone?: string
	readonly locale?: string
	/** tokens the turn used, in and out together */
	readonly tokens?: number | undefined
	/** what the tokens cost, in dollars */
	readonly cost?: number | undefined
	/** the model that answered, by name */
	readonly model?: string | undefined
	readonly files?: ReadonlyArray<TurnFooterFile>
	/** file chips before "+N more"; 2 by default */
	readonly limit?: number
	/** the answer's text, for Copy */
	readonly copy?: string | undefined
	/** pressing a file's chip */
	readonly openedFile?: (path: string) => M
}

/** "18.6K": a token count as people read it. */
export const formatTokenCount = (n: number) => {
	if (!Number.isFinite(n) || n < 0) return "—"
	if (n < 1000) return String(Math.round(n))
	const [value, unit] = n >= 1_000_000 ? [n / 1_000_000, "M"] : [n / 1000, "K"]
	return `${value >= 100 ? Math.round(value) : Math.round(value * 10) / 10}${unit}`
}

/** "$0.42", "$12", "<$0.01": a cost in dollars. */
export const formatCost = (dollars: number, locale?: string) => {
	if (!Number.isFinite(dollars) || dollars < 0) return "—"
	if (dollars > 0 && dollars < 0.01) return "<$0.01"
	return new Intl.NumberFormat(locale ?? "en-US", { style: "currency", currency: "USD", maximumFractionDigits: dollars < 100 ? 2 : 0, minimumFractionDigits: dollars < 100 ? 2 : 0 }).format(dollars)
}

const styles = stylex.create({
	root: { display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: space.md, rowGap: space.xs, minWidth: 0, color: color.faint, fontSize: font.xs },
	facts: { display: "inline-flex", flexWrap: "wrap", alignItems: "center", columnGap: space.sm, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" },
	sep: { color: color.lineStrong },
	stopped: { color: color.warning },
	failed: { color: color.danger },
	running: { display: "inline-flex", alignItems: "center", gap: space.xs, color: color.muted },
	copy: { display: "inline-flex" },
	chips: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.xs, minWidth: 0 },
	chip: {
		display: "inline-flex",
		alignItems: "center",
		gap: space.sm,
		maxInlineSize: "100%",
		minBlockSize: { default: 22, "@media (pointer: coarse)": 32 },
		paddingInline: space.sm,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.tag,
		backgroundColor: { default: color.panel, "@media (hover: hover)": { default: color.panel, ":hover": color.hover } },
		color: color.muted,
		fontFamily: "inherit",
		fontSize: font.xs,
		textAlign: "start",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	pressable: { cursor: "pointer", transform: { default: "none", ":active": `scale(${motion.press})` }, transitionProperty: "transform, background-color", transitionDuration: motion.fast },
	name: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontFamily: font.mono },
})

const timeOf = (iso: string, timeZone: string | undefined, locale: string | undefined) =>
	new Date(iso).toLocaleTimeString(locale ?? "en-US", { hour: "numeric", minute: "2-digit", ...(timeZone === undefined ? {} : { timeZone }) })

export const TurnFooter = <M>(h: Html.H<M>, o: TurnFooterOptions<M>) => {
	const state = o.state ?? "done"
	const files = o.files ?? []
	const limit = Math.max(0, o.limit ?? 2)
	const shown = files.slice(0, limit)
	const rest = files.slice(limit)
	const restTotal = sumChanges(rest)
	const locale = o.locale
	const facts = [
		state === "running"
			? h.span.attrs({ role: "status", ...sx(styles.running) }).children(Spinner(h, "Working"), `Working · ${formatElapsed(o.elapsed)}`)
			: h.span.attrs(sx(state === "stopped" && styles.stopped, state === "failed" && styles.failed)).children(
				state === "stopped" ? `Stopped after ${formatElapsed(o.elapsed)}` : state === "failed" ? `Failed after ${formatElapsed(o.elapsed)}` : formatElapsed(o.elapsed),
			),
		o.at !== undefined && state !== "running" && h.time.attrs({ datetime: o.at, title: new Date(o.at).toISOString() }).children(timeOf(o.at, o.timeZone, locale)),
		o.model !== undefined && h.span.children(o.model),
		o.tokens !== undefined && h.span.attrs({ title: `${formatNumber(o.tokens, locale)} tokens` }).children(`${formatTokenCount(o.tokens)} tokens`),
		o.cost !== undefined && h.span.children(formatCost(o.cost, locale)),
	].filter((f) => f !== false)
	const chip = (file: TurnFooterFile) => {
		const name = file.path.split("/").at(-1) ?? file.path
		const body = [h.span.attrs(sx(styles.name)).children(middleTruncate(name, 24)), DiffStat(h, { additions: file.additions, deletions: file.deletions })]
		return o.openedFile === undefined
			? h.span.key(file.path).attrs({ title: file.path, ...sx(styles.chip) }).children(body)
			: h.button.key(file.path).attrs({ type: "button", title: `Open ${file.path}`, ...sx(styles.chip, styles.pressable) }).on("click", o.openedFile(file.path)).children(body)
	}
	return h.div.attrs(sx(styles.root)).children(
		h.span.attrs(sx(styles.facts)).children(
			facts.flatMap((fact, i) => (i === 0 ? [fact] : [h.span.attrs({ "aria-hidden": "true", ...sx(styles.sep) }).children("·"), fact])),
		),
		o.copy !== undefined && state !== "running" && h.span.attrs(sx(styles.copy)).children(
			CopyButton(h, { key: `copy:${o.key}`, props: { value: o.copy, label: "Copy", accessibleName: "Copy the answer" } }),
		),
		files.length > 0 && h.span.attrs({ role: "group", "aria-label": "Files changed in this turn", ...sx(styles.chips) }).children(
			shown.map(chip),
			rest.length > 0 && h.span.attrs({ title: rest.map((f) => f.path).join("\n"), ...sx(styles.chip) }).children(
				`+${formatNumber(rest.length, locale)} more`,
				DiffStat(h, restTotal),
			),
		),
	)
}
