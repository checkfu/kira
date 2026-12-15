import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { sx } from "./Sx.ts"
import { initials } from "./domain/Format.ts"
import { Glyph } from "./domain/Glyph.ts"
import { color, corner, font, stroke, weight } from "./tokens.stylex.ts"
import { iconStroke } from "./IconStroke.ts"
import { PersonaAvatar } from "./Persona.ts"
import { agentMark, agentSpark } from "./icons/agent.ts"

const styles = stylex.create({
	noOne: { flexShrink: 0, color: color.muted, opacity: 0.8 },
	icon: { flexShrink: 0 },
	avatar: {
		display: "inline-flex",
		flexShrink: 0,
		alignItems: "center",
		justifyContent: "center",
		fontWeight: weight.semibold,
		letterSpacing: "0.01em",
		overflow: "hidden",
		boxShadow: `inset 0 0 0 1px light-dark(rgb(24 24 27 / 0.08), rgb(255 255 255 / 0.08))`,
		userSelect: "none",
	},
	// fixed shape: neutral and raised, with a hairline ring a touch stronger than a person's; a glyph
	// looks the same in every theme
	agentTile: {
		backgroundColor: color.raised,
		color: color.fg,
		boxShadow: `inset 0 0 0 ${stroke.hairline} ${color.lineStrong}, 0 1px 1px light-dark(rgb(24 24 27 / 0.04), rgb(0 0 0 / 0.3))`,
	},
	agentMark: { display: "block", flexShrink: 0 },
	initials: { "::before": { content: "attr(data-initials)" } },
	box: (size: string, fontSize: string, borderRadius: string) => ({
		width: size,
		height: size,
		fontSize,
		borderRadius,
	}),
	tint: (backgroundColor: string, color: string) => ({ backgroundColor, color }),
	swatchColor: (backgroundColor: string) => ({ backgroundColor }),
	image: {
		display: "block",
		width: "100%",
		height: "100%",
		objectFit: "cover",
		borderRadius: "inherit",
	},
	face: { position: "relative", display: "inline-grid", flexShrink: 0 },
	presence: {
		position: "absolute",
		insetInlineEnd: -2,
		insetBlockEnd: -2,
		width: 8,
		height: 8,
		borderRadius: corner.pill,
		boxShadow: `0 0 0 2px ${color.overlay}`,
	},
	active: { backgroundColor: color.success },
	away: {
		backgroundColor: color.overlay,
		boxShadow: `inset 0 0 0 1.5px ${color.faint}, 0 0 0 2px ${color.overlay}`,
	},
	dnd: { backgroundColor: color.danger },
	offline: {
		backgroundColor: color.overlay,
		boxShadow: `inset 0 0 0 1.5px ${color.lineStrong}, 0 0 0 2px ${color.overlay}`,
	},
	swatch: { flexShrink: 0, width: 8, height: 8, margin: 3, borderRadius: corner.pill },
	/** a face beside a name, large enough that its shape and eyes read: a pill is half as tall as wide */
	persona: { width: 24, height: 24, marginBlock: -2 },
	/** 16px in the room of a 14px mark, so the words after it line up with the rows around */
	personaSmall: { margin: -1 },
	/** an icon in its color's tile */
	tile: {
		flexShrink: 0,
		display: "inline-grid",
		placeItems: "center",
		width: 20,
		height: 20,
		borderRadius: corner.control,
	},
	tileIcon: { color: "inherit" },
	tileTint: (tint: string) => ({
		color: tint,
		backgroundColor: `color-mix(in srgb, ${tint} 12%, transparent)`,
	}),
	text: { flexShrink: 0, width: 14, textAlign: "center", fontSize: font.sm, color: color.faint },
	mark: {
		display: "inline-flex",
		flexShrink: 0,
		alignItems: "center",
		justifyContent: "center",
		borderRadius: corner.control,
		backgroundColor: color.accent,
		color: color.accentFg,
		fontWeight: weight.bold,
	},
})

// the schema is host-free, so shared component logic can carry marks; this file draws them
export { Glyph }

const svg = <M>(h: Html.H<M>, label: string) =>
	h.svg.attrs({
		width: "14",
		height: "14",
		viewBox: "0 0 14 14",
		role: "img",
		"aria-label": label,
		...sx(styles.icon),
	})

const MARKS = {
	check: "M4.4 7.2l1.8 1.8 3.4-3.6",
	cross: "M5 5l4 4M9 5l-4 4",
	arrow: "M4.5 7h5M7.5 5l2 2-2 2",
	slash: "M4.6 5.9h4.8M4.6 8.1h4.8",
	swap: "M4.3 7h5.4M5.7 5.5 4.2 7l1.5 1.5M8.3 5.5 9.8 7 8.3 8.5",
} as const

// colours go in `style`, not the fill and stroke attributes, so a theme's variable works as one
export const Ring = <M>(h: Html.H<M>, ring: Extract<Glyph, { _tag: "Ring" }>) => {
	const { color: tone, progress, dashed, mark, label } = ring
	if (progress >= 1) {
		return svg(h, label).children(
			h.circle.attrs({ cx: "7", cy: "7", r: "6.75", style: `fill: ${tone}` }),
			mark !== undefined &&
				h.path.attrs({
					d: MARKS[mark],
					style: `stroke: ${color.panel}`,
					"stroke-width": "1.5",
					fill: "none",
					"stroke-linecap": "round",
					"stroke-linejoin": "round",
				}),
		)
	}
	// the filled part is a solid pie: a stroke as wide as its circle is across, so there's no hole
	const length = 2 * Math.PI * 1.75
	return svg(h, label).children(
		h.circle.attrs({
			cx: "7",
			cy: "7",
			r: "6",
			fill: "none",
			style: `stroke: ${tone}`,
			"stroke-width": "1.5",
			"stroke-dasharray": dashed === true ? "1.4 1.6" : undefined,
		}),
		progress > 0 &&
			h.circle.attrs({
				cx: "7",
				cy: "7",
				r: "1.75",
				fill: "none",
				style: `stroke: ${tone}`,
				"stroke-width": "3.5",
				"stroke-dasharray": `${length * progress} ${length}`,
				transform: "rotate(-90 7 7)",
			}),
		mark !== undefined &&
			h.path.attrs({
				d: MARKS[mark],
				style: `stroke: ${tone}`,
				"stroke-width": "1.3",
				fill: "none",
				"stroke-linecap": "round",
				"stroke-linejoin": "round",
			}),
	)
}

export const Bars = <M>(h: Html.H<M>, bars: Extract<Glyph, { _tag: "Bars" }>) => {
	if (bars.alert === true) {
		return svg(h, bars.label).children(
			h.rect.attrs({ x: "1", y: "1", width: "12", height: "12", rx: "3", fill: color.warning }),
			h.path.attrs({
				d: "M7 3.8v4.1M7 10.1v.1",
				stroke: color.panel,
				"stroke-width": "1.6",
				"stroke-linecap": "round",
			}),
		)
	}
	if (bars.level <= 0) {
		return svg(h, bars.label).children(
			...[2.5, 6, 9.5].map((x) =>
				h.rect.attrs({
					x: String(x),
					y: "6.4",
					width: "2",
					height: "1.2",
					rx: "0.6",
					fill: color.faint,
				}),
			),
		)
	}
	return svg(h, bars.label).children(
		...[0, 1, 2].map((i) =>
			h.rect.attrs({
				x: String(2 + i * 3.6),
				y: String(9 - i * 3),
				width: "2.4",
				height: String(3 + i * 3),
				rx: "0.8",
				fill: i < bars.level ? color.fg : color.lineStrong,
			}),
		),
	)
}

const HUES = [215, 255, 330, 15, 38, 150, 185, 280]

// The agent mark: a four-point spark with a small companion, drawn on a 24-unit grid so it stays
// crisp from 14px to 40px. It sits on a neutral raised tile with a hairline ring, not a colored disc,
// so a thread full of agents stays calm and their names do the identifying.
const AGENT_MARK = agentMark
const AGENT_SPARK = agentSpark

/** The agent mark on its own, at `size` px: for an avatar, an empty state or a button. */
export const AgentMark = <M>(h: Html.H<M>, size = 16) =>
	h.svg
		.attrs({
			width: String(size),
			height: String(size),
			viewBox: "0 0 24 24",
			"aria-hidden": "true",
			...sx(styles.agentMark),
		})
		.children(
			h.path.attrs({ d: AGENT_MARK, fill: "currentColor" }),
			h.path.attrs({ d: AGENT_SPARK, fill: "currentColor", opacity: "0.5" }),
		)

/** No one: a dashed circle with a figure in it, where an avatar would be. */
export const NoOne = <M>(h: Html.H<M>, label: string, size = 14) =>
	h.svg
		.attrs({
			width: String(size),
			height: String(size),
			viewBox: "0 0 14 14",
			role: "img",
			"aria-label": label,
			...sx(styles.noOne),
		})
		.children(
			h.circle.attrs({
				cx: "7",
				cy: "7",
				r: "6.25",
				fill: "none",
				stroke: "currentColor",
				"stroke-width": "1.2",
				"stroke-dasharray": "2.2 1.7",
			}),
			h.circle.attrs({ cx: "7", cy: "5.5", r: "1.7", fill: "currentColor" }),
			h.path.attrs({ d: "M4.2 10.3c.6-1.4 1.6-2.1 2.8-2.1s2.2.7 2.8 2.1z", fill: "currentColor" }),
		)

/**
 * Initials on a hue fixed by the id. An agent is a rounded square with the agent mark on a neutral
 * tile instead. Anyone may bring their own picture with `image` (a URL); the name stays its label.
 */
export const Avatar = <M>(
	h: Html.H<M>,
	who: {
		/** A stable id, which picks the color, so one person keeps theirs everywhere. */
		readonly id: string
		/** The full name: the initials come from it, and it labels the avatar. */
		readonly name: string
		/** Draws an agent: a rounded square with the agent mark. */
		readonly agent?: boolean
		/** Draws an app that isn't an agent (a poll, a build bot): a rounded square with its initials, no mark. */
		readonly app?: boolean | undefined
		/** A picture's URL, shown instead of the initials. */
		readonly image?: string | undefined
	},
	size = 18,
) => {
	let hash = 0
	for (let i = 0; i < who.id.length; i++) hash = (hash * 31 + who.id.charCodeAt(i)) >>> 0
	const agent = who.agent === true
	const hue = HUES[hash % HUES.length]
	const letters = initials(who.name)
	const box = styles.box(
		`${size}px`,
		`${Math.max(8, size * 0.42)}px`,
		`${agent || who.app === true ? Math.round(size * 0.3) : size}px`,
	)
	// a pale tint with ink of the same hue: people stay distinguishable without loud discs
	const tint =
		!agent &&
		who.image === undefined &&
		styles.tint(
			`light-dark(hsl(${hue} 70% 93%), hsl(${hue} 30% 22%))`,
			`light-dark(hsl(${hue} 45% 30%), hsl(${hue} 70% 82%))`,
		)
	// the initials are drawn, not text: the avatar is a picture named by the whole name, so a control
	// it sits in reads "Assignee: Grace Hopper", not "GH"
	const drawn = who.image === undefined && !agent
	return h.span
		.attrs({
			role: "img",
			"aria-label": who.name,
			title: who.name,
			"data-initials": drawn ? letters : undefined,
			...sx(styles.avatar, agent && styles.agentTile, drawn && styles.initials, box, tint),
		})
		.children(
			who.image !== undefined
				? h.img.attrs({
						src: who.image,
						alt: "",
						width: String(size),
						height: String(size),
						...sx(styles.image),
					})
				: agent
					? AgentMark(h, Math.max(10, Math.round(size * 0.66)))
					: null,
		)
}

const TEXT_ICONS = {
	lock: "M5 7V5a3 3 0 0 1 6 0v2M4 7h8v6H4z",
	mail: "M2.5 4h11v8h-11zm0 0L8 8.5 13.5 4",
	chat: "M3 3.5h10v7H7.5L4.5 13v-2.5H3z",
	form: "M4 2.5h8v11H4zM6 5.5h4M6 8h4M6 10.5h2",
	phone:
		"M4.5 2.5h2l1 3-1.5 1a7 7 0 0 0 3.5 3.5l1-1.5 3 1v2a1.5 1.5 0 0 1-1.5 1.5A10 10 0 0 1 3 4a1.5 1.5 0 0 1 1.5-1.5Z",
	// what starts an automation: a schedule, a webhook, a change, a person, a queue
	calendar: "M3 4h10v9H3zM3 7h10M6 2.5v3M10 2.5v3",
	link: "M7 9a2.5 2.5 0 0 0 3.5 0l2-2a2.5 2.5 0 0 0-3.5-3.5l-.5.5M9 7a2.5 2.5 0 0 0-3.5 0l-2 2a2.5 2.5 0 0 0 3.5 3.5l.5-.5",
	pulse: "M2 8h3l1.5-3.5 3 7L11 8h3",
	clock: "M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11ZM8 5v3l2 1.3",
	person: "M8 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM3 13.5a5 5 0 0 1 10 0",
	inbox: "M2.5 9 4 3.5h8L13.5 9v3.5h-11zM2.5 9h3l1 1.5h3l1-1.5h3",
	// what a list of files holds
	doc: "M4 2.5h5l3 3v8H4zM9 2.5v3h3",
	table: "M2.5 3.5h11v9h-11zM2.5 6.5h11M6.5 3.5v9",
	// what a record's menu does
	tag: "M2.5 8.5v-6h6l5 5-6 6zM5.5 5.5h.01",
	star: "m8 2.5 1.7 3.5 3.8.5-2.8 2.7.7 3.8L8 11.2 4.6 13l.7-3.8L2.5 6.5 6.3 6z",
	copy: "M6 6h7.5v7.5H6zM10 3.5V2.5H2.5V10h1",
	cube: "M8 2.5 3 5v6l5 2.5 5-2.5V5zM3 5l5 2.5L13 5M8 7.5v6",
	archive: "M2.5 3h11v3h-11zM3.5 6v7h9V6M6.5 8.5h3",
	open: "M9 2.5h4.5V7M13.5 2.5 7.5 8.5M6.5 3.5h-4v10h10v-4",
} as const

/** A line icon; with a tint, in a small tile of its color. */
const TextIcon = <M>(h: Html.H<M>, icon: keyof typeof TEXT_ICONS, tint: string | undefined) => {
	const drawn = h.svg
		.attrs({
			width: "14",
			height: "14",
			viewBox: "0 0 16 16",
			fill: "none",
			"aria-hidden": "true",
			...sx(styles.text, tint !== undefined && styles.tileIcon),
		})
		.children(
			h.path.attrs({
				d: TEXT_ICONS[icon],
				stroke: "currentColor",
				"stroke-width": "1.5",
				"stroke-linejoin": "round",
				"stroke-linecap": "round",
				...sx(iconStroke.w150),
			}),
		)
	return tint === undefined
		? drawn
		: h.span
				.attrs({ "aria-hidden": "true", ...sx(styles.tile, styles.tileTint(tint)) })
				.children(drawn)
}

/** Any glyph. */
export const GlyphView = <M>(h: Html.H<M>, glyph: Glyph, size = 16) =>
	glyph._tag === "Ring"
		? Ring(h, glyph)
		: glyph._tag === "Bars"
			? Bars(h, glyph)
			: glyph._tag === "Person"
				? glyph.presence === undefined
					? Avatar(h, glyph, size)
					: h.span
							.attrs(sx(styles.face))
							.children(
								Avatar(h, glyph, size),
								h.span.attrs({
									"aria-hidden": "true",
									...sx(styles.presence, styles[glyph.presence]),
								}),
							)
				: glyph._tag === "Swatch"
					? h.span.attrs(sx(styles.swatch, styles.swatchColor(glyph.color)))
					: glyph._tag === "Face"
						? PersonaAvatar(
								h,
								glyph.small === true
									? { persona: glyph.persona, size: "xs", style: styles.personaSmall }
									: { persona: glyph.persona, style: styles.persona },
							)
						: glyph.icon !== undefined
							? TextIcon(h, glyph.icon, glyph.tint)
							: h.span.attrs(sx(styles.text)).children(glyph.text)

/** An app's mark: one letter on the accent, drawn rather than text, so it never joins a name. */
export const Mark = <M>(h: Html.H<M>, letter: string, size = 18) =>
	h.span.attrs({
		"aria-hidden": "true",
		"data-initials": letter,
		...sx(
			styles.mark,
			styles.initials,
			styles.box(`${size}px`, `${size * 0.62}px`, corner.control),
		),
	})
