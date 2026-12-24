import { deflateSync, strToU8, zipSync } from "fflate"
import { writeMessage, writeSchema } from "../src/ui/uicontext/components/canvas/Kiwi.ts"
import type { Definition, Value } from "../src/ui/uicontext/components/canvas/Kiwi.ts"

// An archive of layers as another design app writes one, made here in the format the reader reads,
// with the fields it is known to carry: it is not one captured from an app.

const message = (
	name: string,
	...fields: ReadonlyArray<readonly [string, string]>
): Definition => ({
	name,
	kind: "message",
	fields: fields.map(([field, type], at) => ({
		name: field,
		type: type.replace("[]", ""),
		array: type.endsWith("[]"),
		value: at + 1,
	})),
})

const SCHEMA = [
	message("Guid", ["sessionID", "uint"], ["localID", "uint"]),
	message("Parent", ["guid", "Guid"], ["position", "string"]),
	message("Vector", ["x", "float"], ["y", "float"]),
	message("Color", ["r", "float"], ["g", "float"], ["b", "float"], ["a", "float"]),
	message(
		"Matrix",
		["m00", "float"],
		["m01", "float"],
		["m02", "float"],
		["m10", "float"],
		["m11", "float"],
		["m12", "float"],
	),
	message("Alias", ["guid", "Guid"]),
	message(
		"Held",
		["alias", "Alias"],
		["colorValue", "Color"],
		["floatValue", "float"],
		["textValue", "string"],
	),
	message("Data", ["value", "Held"]),
	message("Entry", ["modeID", "Guid"], ["variableData", "Data"]),
	message("Values", ["entries", "Entry[]"]),
	message("Tie", ["variableField", "string"], ["variableData", "Data"]),
	message("Ties", ["entries", "Tie[]"]),
	message("SetMode", ["id", "Guid"], ["name", "string"], ["sortPosition", "string"]),
	message("SetId", ["guid", "Guid"]),
	message("InMode", ["variableSetID", "SetId"], ["variableModeID", "Guid"]),
	message("InModes", ["entries", "InMode[]"]),
	message("Image", ["hash", "byte[]"]),
	message("Stop", ["color", "Color"], ["position", "float"]),
	message(
		"Paint",
		["type", "string"],
		["color", "Color"],
		["opacity", "float"],
		["visible", "bool"],
		["stops", "Stop[]"],
		["colorVar", "Data"],
		["transform", "Matrix"],
		["image", "Image"],
		["imageScaleMode", "string"],
		["originalImageWidth", "float"],
		["scale", "float"],
	),
	message(
		"Effect",
		["type", "string"],
		["color", "Color"],
		["offset", "Vector"],
		["radius", "float"],
		["spread", "float"],
	),
	message("Font", ["family", "string"], ["style", "string"]),
	message("Amount", ["value", "float"], ["units", "string"]),
	message("Words", ["characters", "string"]),
	message("Path", ["commandsBlob", "uint"], ["windingRule", "string"]),
	message("Way", ["guids", "Guid[]"]),
	message(
		"Override",
		["guidPath", "Way"],
		["textData", "Words"],
		["visible", "bool"],
		["fillPaints", "Paint[]"],
		["overriddenSymbolID", "Guid"],
	),
	message("Symbol", ["symbolID", "Guid"], ["symbolOverrides", "Override[]"]),
	message(
		"Node",
		["guid", "Guid"],
		["parentIndex", "Parent"],
		["type", "string"],
		["name", "string"],
		["visible", "bool"],
		["mask", "bool"],
		["opacity", "float"],
		["size", "Vector"],
		["transform", "Matrix"],
		["cornerRadius", "float"],
		["fillPaints", "Paint[]"],
		["strokePaints", "Paint[]"],
		["strokeWeight", "float"],
		["strokeAlign", "string"],
		["effects", "Effect[]"],
		["stackMode", "string"],
		["stackSpacing", "float"],
		["stackHorizontalPadding", "float"],
		["stackVerticalPadding", "float"],
		["stackPrimaryAlignItems", "string"],
		["stackCounterAlignItems", "string"],
		["stackPrimarySizing", "string"],
		["stackCounterSizing", "string"],
		["stackChildPrimaryGrow", "float"],
		["stackChildAlignSelf", "string"],
		["stackPositioning", "string"],
		["fontName", "Font"],
		["fontSize", "float"],
		["lineHeight", "Amount"],
		["letterSpacing", "Amount"],
		["textAutoResize", "string"],
		["textData", "Words"],
		["fillGeometry", "Path[]"],
		["strokeGeometry", "Path[]"],
		["symbolData", "Symbol"],
		["internalOnly", "bool"],
		["backgroundColor", "Color"],
		["overriddenSymbolID", "Guid"],
		["variableSetID", "SetId"],
		["variableDataValues", "Values"],
		["variableSetModes", "SetMode[]"],
		["variableConsumptionMap", "Ties"],
		["variableModeBySetMap", "InModes"],
	),
	message("Blob", ["bytes", "byte[]"]),
	message("Message", ["nodeChanges", "Node[]"], ["blobs", "Blob[]"]),
]

export interface Fields {
	readonly [key: string]: Value
}

export const id = (n: number) => ({ sessionID: 1, localID: n })
export const color = (r: number, g: number, b: number, a = 1) => ({ r, g, b, a })
export const painted = (r: number, g: number, b: number) => [
	{ type: "SOLID", color: color(r, g, b) },
]
export const at = (x: number, y: number) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y })
export const node = (n: number, parent: number, type: string, fields: Fields) =>
	({
		guid: id(n),
		parentIndex: { guid: id(parent), position: String.fromCharCode(32 + n) },
		type,
		...fields,
	}) satisfies Fields
const PAGE = node(1, 0, "CANVAS", { name: "Page" })

/** An outline: each step its letter's number, then its points. */
export const outline = (...steps: ReadonlyArray<ReadonlyArray<number>>) => {
	const bytes = steps.flatMap(([step = 0, ...points]) => {
		const view = new DataView(new ArrayBuffer(points.length * 4))
		points.forEach((point, nth) => view.setFloat32(nth * 4, point, true))
		return [step, ...new Uint8Array(view.buffer)]
	})
	return new Uint8Array(bytes)
}
export const SQUARE = outline([1, 0, 0], [2, 20, 0], [2, 20, 20], [2, 0, 20], [0])

export const archive = (nodes: ReadonlyArray<Fields>, blobs: ReadonlyArray<Uint8Array> = []) => {
	const parts = [
		deflateSync(writeSchema(SCHEMA)),
		deflateSync(
			writeMessage(SCHEMA, "Message", {
				nodeChanges: [PAGE, ...nodes],
				blobs: blobs.map((bytes) => ({ bytes })),
			}),
		),
	]
	const size = 12 + parts.reduce((sum, part) => sum + 4 + part.length, 0)
	const all = new Uint8Array(size)
	const view = new DataView(all.buffer)
	all.set(new TextEncoder().encode("abc-defg"))
	let from = 12
	for (const part of parts) {
		view.setUint32(from, part.length, true)
		all.set(part, from + 4)
		from += 4 + part.length
	}
	return all
}

/** The one picture beside the archive of a saved file, by the name the archive has for it. */
export const PICTURE = "15fc7138d1b9a204175042420bdf4e3042d58ec2"
export const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])

/** The same layers saved as a file, put together as real ones were seen to be. */
export const savedFile = (nodes: ReadonlyArray<Fields>, files: Record<string, Uint8Array> = {}) => {
	const bytes = archive(nodes)
	bytes.set(strToU8("abc-kiwi"))
	return zipSync({
		"canvas.abc": bytes,
		"meta.json": strToU8("{}"),
		[`images/${PICTURE}`]: PNG,
		...files,
	})
}
