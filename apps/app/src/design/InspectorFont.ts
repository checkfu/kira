import type { Html } from "effect/ui/html"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Slider } from "../ui/uicontext/components/Slider.ts"
import { Switch } from "../ui/uicontext/components/Switch.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { axesOf, featuresOf } from "./Fonts.ts"
import type { Carried } from "./Fonts.ts"
import {
	axisName,
	featureName,
	isOn,
	readSettings,
	stepOf,
	switched,
	withSetting,
} from "./FontSettings.ts"
import { styles } from "./InspectorStyles.ts"
import type { Layer } from "./StageTypes.ts"

// What a text's own font can do: a slider for each thing a variable font changes along, and a
// switch for each other way its letters can be drawn. Nothing for a font that can do neither.

const FEATURES = "Letter features"
const WEIGHT = "font-weight"
const VARIATION = "font-variation-settings"
const FEATURE = "font-feature-settings"

export const FontSettings = <M>(
	h: Html.H<M>,
	options: {
		readonly layer: Layer
		readonly font: Carried | undefined
		readonly locked: boolean
		readonly open: boolean
		readonly to: {
			readonly styled: (props: ReadonlyArray<string>, value: string) => M
			readonly tinted: (props: ReadonlyArray<string>, value: string, live: boolean) => M
			readonly eachSide: (label: string) => M
		}
	},
) => {
	const { layer, font, locked, open, to } = options
	const varied = layer.styles[VARIATION] ?? ""
	const settings = readSettings(varied)
	const features = featuresOf(font)
	const feature = layer.styles[FEATURE] ?? ""
	const on = readSettings(feature)
	return [
		...axesOf(font).map((axis) => {
			// its weight is CSS's own property, so that bold words and the weight above agree with it
			const weight = axis.tag === "wght"
			const prop = weight ? WEIGHT : VARIATION
			const value = weight
				? Number(layer.styles[WEIGHT] ?? "") || axis.start
				: settings.get(axis.tag)
			const said = (next: number) =>
				weight ? String(Math.round(next)) : withSetting(varied, axis.tag, next)
			return h.div
				.key(`axis:${axis.tag}`)
				.attrs(sx(styles.wide))
				.children(
					Slider(h, {
						key: `${layer.id}:axis:${axis.tag}`,
						label: weight ? "Exact weight" : axisName(axis),
						value: Math.min(axis.max, Math.max(axis.min, value ?? axis.start)),
						min: axis.min,
						max: axis.max,
						step: stepOf(axis),
						disabled: locked,
						onMove: (next) => to.tinted([prop], said(next), true),
						onCommit: (next) => to.tinted([prop], said(next), false),
					}),
				)
		}),
		features.length > 0 &&
			h.div
				.key("features")
				.attrs(sx(styles.wide, styles.stack))
				.children(
					Button(h, { size: "sm", emphasis: "ghost", style: styles.more })
						.attrs({ "aria-expanded": open ? "true" : "false" })
						.on("click", to.eachSide(FEATURES))
						.children(FEATURES),
					open &&
						features.map((each) =>
							h.div
								.key(each.tag)
								.attrs({ title: each.tag })
								.children(
									Switch(h, {
										key: `${layer.id}:feature:${each.tag}`,
										checked: isOn(on, each.tag),
										disabled: locked,
										size: "sm",
										label: featureName(each),
										onToggle: () => to.styled([FEATURE], switched(feature, each.tag)),
									}),
								),
						),
				),
	]
}

/** Whether the letters' switches are open, of what the page keeps open. */
export const featuresOpen = (eachSide: ReadonlyArray<string> | undefined): boolean =>
	eachSide?.includes(FEATURES) === true
