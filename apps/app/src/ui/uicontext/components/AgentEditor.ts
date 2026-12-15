// Trimmed from the kit's AgentEditor.ts: only AgentAvatar and AgentPicture, which FlowDiagram and StepPanel use.
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { sx } from "./Sx.ts"
import { initials } from "./domain/Format.ts"
import { tint } from "./tints.stylex.ts"
import { color, corner, font, leading, tracking, weight } from "./tokens.stylex.ts"
import type { AgentPicture } from "./domain/AgentOption.ts"

export { AgentOption, AgentPicture } from "./domain/AgentOption.ts"

// ---------------------------------------------------------------------------
// Avatar
// ---------------------------------------------------------------------------

const avatarStyles = stylex.create({
	base: {
		display: "inline-flex",
		flexShrink: 0,
		alignItems: "center",
		justifyContent: "center",
		overflow: "hidden",
		borderRadius: corner.control,
		fontWeight: weight.semibold,
		letterSpacing: tracking.label,
		lineHeight: leading.solid,
		userSelect: "none",
		objectFit: "cover",
		// a hairline keeps pale tints and photos crisp against the panel
		boxShadow: `inset 0 0 0 1px ${tint.fgWash}`,
	},
	sm: { width: 20, height: 20, fontSize: font.xxs, borderRadius: corner.tag },
	md: { width: 32, height: 32, fontSize: font.xs },
	lg: { width: 48, height: 48, fontSize: font.base, borderRadius: corner.card },
	emoji: { backgroundColor: color.raised },
})

// Eight hues, tinted from the theme so they hold in light and dark.
const hues = stylex.create({
	h0: {
		backgroundColor: `color-mix(in srgb, ${color.accent} 12%, ${color.panel})`,
		color: color.accent,
	},
	h1: {
		backgroundColor: `color-mix(in srgb, ${color.agent} 12%, ${color.panel})`,
		color: color.agent,
	},
	h2: {
		backgroundColor: `color-mix(in srgb, ${color.info} 12%, ${color.panel})`,
		color: color.info,
	},
	h3: {
		backgroundColor: `color-mix(in srgb, ${color.success} 12%, ${color.panel})`,
		color: color.success,
	},
	h4: {
		backgroundColor: `color-mix(in srgb, ${color.warning} 12%, ${color.panel})`,
		color: color.warning,
	},
	h5: {
		backgroundColor: `color-mix(in srgb, ${color.danger} 12%, ${color.panel})`,
		color: color.danger,
	},
	h6: {
		backgroundColor: `color-mix(in srgb, ${color.caution} 12%, ${color.panel})`,
		color: color.caution,
	},
	h7: {
		backgroundColor: `color-mix(in srgb, ${color.done} 12%, ${color.panel})`,
		color: color.done,
	},
})
const hueList = [hues.h0, hues.h1, hues.h2, hues.h3, hues.h4, hues.h5, hues.h6, hues.h7]

/** An agent's avatar. Decorative: the agent's name always sits beside it. */
export const AgentAvatar = <M>(
	h: Html.H<M>,
	agent: {
		/** the agent's id: it picks the initial's color */
		readonly id: string
		/** the agent's name: its first letter shows without a picture */
		readonly name: string
		/** an image or an emoji; a colored initial when left out */
		readonly picture?: AgentPicture | undefined
	},
	size: "sm" | "md" | "lg" = "md",
) => {
	let hash = 0
	for (let i = 0; i < agent.id.length; i++) {
		hash = (hash * 31 + agent.id.charCodeAt(i)) >>> 0
	}
	const picture = agent.picture
	if (picture?.src !== undefined) {
		return h.img.attrs({ src: picture.src, alt: "", ...sx(avatarStyles.base, avatarStyles[size]) })
	}
	return h.span
		.attrs({
			"aria-hidden": "true",
			...sx(
				avatarStyles.base,
				avatarStyles[size],
				picture?.emoji === undefined ? hueList[hash % hueList.length] : avatarStyles.emoji,
			),
		})
		.children(picture?.emoji ?? initials(agent.name))
}
