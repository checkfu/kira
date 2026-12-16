import type { Shown } from "./TextParts.ts"
import type { Layer } from "./StageTypes.ts"

/**
 * What the inspector shows for several layers picked: the first one's styles, but a property the
 * picked layers do not all hold the same value of is left out of them and named in `mixed`, so its
 * field says "Mixed" in place of one layer's value. A value typed there goes on every layer picked.
 */
export const mixedAcross = (shown: Shown, others: ReadonlyArray<Layer>): Shown => {
	if (others.length === 0) {
		return shown
	}
	const mixed = new Set(shown.mixed)
	const styles = { ...shown.layer.styles }
	const props = new Set([
		...Object.keys(styles),
		...others.flatMap((each) => Object.keys(each.styles)),
	])
	for (const prop of props) {
		const values = new Set([styles[prop] ?? "", ...others.map((each) => each.styles[prop] ?? "")])
		if (values.size > 1) {
			mixed.add(prop)
			delete styles[prop]
		}
	}
	return { layer: { ...shown.layer, styles }, mixed }
}
