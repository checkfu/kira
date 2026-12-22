import { Option, Schema } from "effect"

export const Format = Schema.Literals(["png", "jpg", "webp", "avif", "svg", "pdf", "html"])
export type Format = typeof Format.Type
export const SCALES = [0.5, 1, 2, 3, 4] as const
export const WIDEST = 16_000
export const MAX_EXPORTS = 12
export const MAX_SUFFIX = 40

export const ExportSize = Schema.TaggedUnion({
	Times: { by: Schema.Finite },
	Width: { px: Schema.Finite },
	Height: { px: Schema.Finite },
})
export type ExportSize = typeof ExportSize.Type

export const ExportSetting = Schema.Struct({
	as: Format,
	size: ExportSize,
	suffix: Schema.String,
})
export type ExportSetting = typeof ExportSetting.Type

const saved = Schema.Array(ExportSetting).check(
	Schema.isMinLength(1),
	Schema.isMaxLength(MAX_EXPORTS),
)
const read = Schema.decodeUnknownOption(Schema.fromJsonString(saved), { onExcessProperty: "error" })

export const savedExports = (value: string | null | undefined) => {
	if (!value || value.length > 8192) {
		return undefined
	}
	const settings = Option.getOrUndefined(read(value))
	return settings?.every(
		({ size, suffix }) =>
			suffix.length <= MAX_SUFFIX &&
			!/[\\/<>:"|?*]/u.test(suffix) &&
			!/\p{Cc}/u.test(suffix) &&
			(size._tag === "Times"
				? SCALES.some((scale) => scale === size.by)
				: Number.isInteger(size.px) && size.px >= 1 && size.px <= WIDEST),
	)
		? settings
		: undefined
}
