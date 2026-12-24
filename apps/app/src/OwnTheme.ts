import type { OwnTheme } from "@kira/board/Preferences"
import { createAppTheme } from "./ui/uicontext/components/AppTheme.ts"
import type { ColorToken } from "./ui/uicontext/components/AppTheme.ts"
import { contrastRatio } from "./ui/uicontext/components/contrast.ts"
import { inkOn } from "./ui/uicontext/components/theme/custom.ts"
import { colorValues } from "./ui/uicontext/components/tokenValues.ts"

// A person's own theme: three colors they pick, and every other color of the app worked out from
// them. It is light or dark by its background, whatever the device asks for. What is worked out
// always reads on every surface of the theme, as the app's own colors do; the three picked are the
// person's, so they are told where one is hard to read (`hardToRead`) and offered the nearest that
// reads (`readable`).

/** The three a person picks. */
export type Picked = Pick<OwnTheme, "background" | "text" | "accent">
export const PICKED = ["background", "text", "accent"] as const satisfies ReadonlyArray<
	keyof Picked
>

/** The least contrast of words, and of the edge of a control, by WCAG AA. */
export const WORDS = 4.5
const EDGE = 3

const channels = (hex: string) => {
	const n = Number.parseInt(hex.slice(1), 16)
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const
}

/** `part` of the way from one color to another. */
const mix = (from: string, to: string, part: number): string => {
	const target = channels(to)
	return `#${channels(from)
		.map((value, at) =>
			Math.round(value + ((target[at] ?? 0) - value) * part)
				.toString(16)
				.padStart(2, "0"),
		)
		.join("")}`
}

const STEPS = 50

/** The first color on the way to `end` that `reads`; `end` when none on the way does. */
const until = (start: string, end: string, reads: (each: string) => boolean): string => {
	for (let step = 0; step <= STEPS; step++) {
		const each = mix(start, end, step / STEPS)
		if (reads(each)) {
			return each
		}
	}
	return end
}

/** Whether a theme on this background is a dark one: white reads on it better than black. */
export const isDark = (background: string): boolean =>
	contrastRatio("#ffffff", background) > contrastRatio("#000000", background)

/** What words are drawn on. */
export const SURFACES = [
	"app",
	"panel",
	"sidebar",
	"raised",
	"overlay",
	"hover",
	"selected",
	"pressed",
] as const satisfies ReadonlyArray<ColorToken>

/** The tones, each its own color in the app's own theme and moved only as far as it takes to read here. */
const TONES = [
	"danger",
	"warning",
	"caution",
	"info",
	"success",
	"done",
	"neutral",
	"agent",
] as const satisfies ReadonlyArray<ColorToken>

/** The strongest ink for a background, and the surfaces of a theme on it. */
const groundsOf = (background: string) => {
	const dark = isDark(background)
	const end = dark ? "#ffffff" : "#000000"
	const away = dark ? "#000000" : "#ffffff"
	// a step toward the ink sets a surface apart; on a background of middling light that would cost
	// the ink its contrast, so there the step is away from it
	const step = (part: number) => {
		const toward = mix(background, end, part)
		return contrastRatio(end, toward) >= WORDS + 0.5 ? toward : mix(background, away, part)
	}
	const surfaces = {
		app: background,
		panel: dark ? step(0.03) : mix(background, "#ffffff", 0.6),
		sidebar: step(dark ? 0.012 : 0.025),
		raised: step(dark ? 0.06 : 0.015),
		overlay: dark ? step(0.06) : mix(background, "#ffffff", 0.6),
		hover: step(dark ? 0.09 : 0.03),
		selected: step(dark ? 0.12 : 0.05),
		pressed: step(dark ? 0.14 : 0.07),
	} satisfies Record<(typeof SURFACES)[number], string>
	return { dark, end, step, surfaces, grounds: SURFACES.map((name) => surfaces[name]) }
}

const readsOn = (grounds: ReadonlyArray<string>, least: number) => (ink: string) =>
	grounds.every((ground) => contrastRatio(ink, ground) >= least)

/** The least contrast an ink has on any of the theme's surfaces. */
const worst = (ink: string, grounds: ReadonlyArray<string>) =>
	Math.min(...grounds.map((ground) => contrastRatio(ink, ground)))

/** Those of the picked colors that are hard to read on the theme's surfaces, each with its contrast there. */
export const hardToRead = (picked: Picked) => {
	const { grounds } = groundsOf(picked.background)
	return (["text", "accent"] as const).flatMap((which) => {
		const ratio = worst(picked[which], grounds)
		return ratio >= WORDS ? [] : [{ which, ratio }]
	})
}

/** The theme with its text and accent moved as little as it takes to be read. */
export const readable = <T extends Picked>(picked: T): T => {
	const { end, grounds } = groundsOf(picked.background)
	const reads = readsOn(grounds, WORDS)
	return {
		...picked,
		text: until(picked.text, end, reads),
		accent: until(picked.accent, end, reads),
	}
}

/** Every color of the app, worked out from the three. */
export const colorsOf = ({ background, text, accent }: Picked) => {
	const { dark, end, step, surfaces, grounds } = groundsOf(background)
	const scheme = dark ? "dark" : "light"
	const reads = readsOn(grounds, WORDS)
	// a tone is also drawn on a wash of itself: a chip, a banner
	const tone = (name: (typeof TONES)[number]) =>
		until(
			colorValues[name][scheme],
			end,
			(ink) => reads(ink) && grounds.every((g) => contrastRatio(ink, mix(g, ink, 0.14)) >= WORDS),
		)
	const danger = tone("danger")
	const success = tone("success")
	const warning = tone("warning")
	const caution = tone("caution")
	const info = tone("info")
	const agent = tone("agent")
	const inked = inkOn(accent)
	const accentFg =
		contrastRatio(inked, accent) >= WORDS ? inked : isDark(accent) ? "#ffffff" : "#000000"
	const color = {
		...surfaces,
		line: step(dark ? 0.08 : 0.06),
		lineStrong: step(dark ? 0.14 : 0.1),
		controlLine: until(mix(background, end, 0.4), end, readsOn(grounds, EDGE)),
		fg: text,
		muted: until(mix(text, background, 0.35), end, reads),
		faint: until(mix(text, background, 0.42), end, reads),
		// pressed, it moves away from the words on it, so they read as well as before
		accentDeep: mix(accent, isDark(accent) ? "#000000" : "#ffffff", 0.15),
		danger,
		warning,
		caution,
		info,
		success,
		done: tone("done"),
		neutral: tone("neutral"),
		agent,
	}
	// code is also read on a diff's lines and the words marked in them (Diff.ts)
	const marked = (by: string, line: number, word: number) => (ground: string) =>
		mix(mix(ground, by, line), by, word)
	const code = [surfaces.app, surfaces.panel, surfaces.raised].flatMap((ground) => [
		ground,
		marked(success, 0.08, 0.22)(ground),
		marked(danger, 0.07, 0.18)(ground),
	])
	const written = (start: string) => until(start, end, readsOn(code, WORDS))
	return {
		scheme,
		accent,
		accentFg,
		focusRing: until(accent, end, readsOn(grounds, EDGE)),
		color,
		code,
		syntax: {
			comment: written(color.muted),
			string: written(success),
			number: written(warning),
			keyword: written(agent),
			type: written(info),
			function: written(accent),
			property: written(caution),
		},
	} as const
}

/** The whole theme as the app's tokens. */
export const themeOf = (picked: Picked) => {
	const { accent, accentFg, color, focusRing, scheme, syntax } = colorsOf(picked)
	return createAppTheme({
		scheme,
		accent,
		accentFg,
		focusRing,
		color,
		syntax,
		status: {
			triage: color.warning,
			backlog: color.faint,
			todo: color.muted,
			progress: color.caution,
			review: color.info,
			blocked: color.danger,
			done: color.done,
			canceled: color.neutral,
		},
		priority: {
			urgent: color.danger,
			high: color.warning,
			medium: color.caution,
			low: color.info,
			none: color.faint,
		},
		choice: {
			gray: color.neutral,
			red: color.danger,
			orange: color.warning,
			yellow: color.caution,
			green: color.success,
			blue: color.info,
			indigo: color.done,
			purple: color.agent,
		},
		signal: {
			success: color.success,
			warning: color.warning,
			danger: color.danger,
			info: color.info,
		},
	})
}

/**
 * The theme as one stylesheet over the app's own. Its root wears the app's theme in its style
 * attribute, and `<html>` the light or dark pick, so each line has to win over those.
 */
export const cssOf = (picked: Picked): string => {
	const { scheme, vars } = themeOf(picked)
	const lines = Object.entries(vars).map(([name, value]) => `${name}:${value}!important`)
	// a picture of a whiteboard's ink turns over in the dark, as base.css has it
	const ink = scheme === "dark" ? "invert(93%) hue-rotate(180deg)" : "none"
	return (
		`:root,#app>*{${lines.join(";")};color-scheme:${scheme}!important}` +
		`body{background:${picked.background}!important}` +
		`img[data-board-ink]{filter:${ink}!important}`
	)
}

// --- as text -------------------------------------------------------------------------------------

/** The theme as text to copy: "background #101418, text #e6edf3, accent #4f8ff7". */
export const themeText = (picked: Picked): string =>
	PICKED.map((name) => `${name} ${picked[name]}`).join(", ")

/** The theme in a text, however it is spaced or ordered; null when a color of it is missing. */
export const themeIn = (text: string): Picked | null => {
	const colorNamed = (name: string) =>
		new RegExp(`\\b${name}\\W{1,5}([0-9a-f]{6})\\b`, "iu").exec(text)?.[1]?.toLowerCase()
	const [background, ink, accent] = PICKED.map(colorNamed)
	return background === undefined || ink === undefined || accent === undefined
		? null
		: { background: `#${background}`, text: `#${ink}`, accent: `#${accent}` }
}

/** Ready-made themes, to use as they are or to start from. */
interface Ready extends Picked {
	readonly name: string
}
export const READY: readonly [Ready, ...ReadonlyArray<Ready>] = [
	{ name: "Daylight", background: "#fafafa", text: "#18181b", accent: "#1d56d8" },
	{ name: "Paper", background: "#f8f3e7", text: "#2f2a22", accent: "#8a4212" },
	{ name: "Meadow", background: "#f0f6ef", text: "#1b2a1f", accent: "#17663a" },
	{ name: "Midnight", background: "#0d1220", text: "#e4e9f7", accent: "#8fb0ff" },
	{ name: "Forest", background: "#0f1a15", text: "#e3efe7", accent: "#6fd6a0" },
	{ name: "Plum", background: "#1b1220", text: "#f1e6f5", accent: "#e59ad6" },
]
