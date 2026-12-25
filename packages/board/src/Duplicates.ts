import { Schema } from "effect"
import { CANVAS_OPS } from "./Designs.ts"
import type { Designs } from "./Designs.ts"
import { wholeCanvasOps } from "./DesignWrites.ts"
import type { Docs } from "./Docs.ts"
import { refusal } from "./Refused.ts"
import type { Records } from "./Records.ts"
import type { Op } from "./Canvas.ts"
import type { Carried, Carry } from "./Files.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"
import { Background } from "./Whiteboards.ts"
import type { WhiteboardChange, Whiteboards } from "./Whiteboards.ts"

/**
 * A copy of a design file or a whiteboard: a new file named "<name> copy", in the same place, with
 * what is drawn on the first. A doc has its own copy, with its text. The copy is made as any file
 * is, so it is a line of its own in the history and Undo takes it back; what is drawn is put on it
 * under the same ids, which is what keeps a whiteboard's arrows bound to the shapes they hold and
 * a design's links and instances to the layers they name. Its pictures and fonts are files of its
 * own (`Files.carry`). The first is not touched, and any member may copy it, as any member may read it.
 */

/** A title has room for 256 characters: a long one gives up its end for the word. */
const TITLE_ROOM = 256 - " copy".length

/** The whole of a value, when it is a stored file's address: an image's, a font's, an instance's picture. */
const ADDRESS = /^\/api\/files\/[\w-]+$/u

/**
 * What is drawn on a copy of a design, each picture and font the copy's own. One whose file was put
 * away is not drawn there any more, and is left out: it would have the whole copy refused.
 */
const withFiles = (
	ops: ReadonlyArray<Op>,
	{ has, renamed }: Pick<Carried, "has" | "renamed">,
): ReadonlyArray<Op> =>
	ops.flatMap((op): ReadonlyArray<Op> => {
		switch (op._tag) {
			case "AddLayer": {
				const content = op.content ?? ""
				return [
					{
						...op,
						// a text's words stay as they are, whatever they name
						content: op.kind !== "image" ? content : has(content) ? renamed(content) : "",
						styles: Object.fromEntries(
							Object.entries(op.styles ?? {}).flatMap(([prop, value]) =>
								has(value) ? [[prop, renamed(value)] as const] : [],
							),
						),
					},
				]
			}
			case "SetPartStyle":
				return op.value === null ? [op] : has(op.value) ? [{ ...op, value: renamed(op.value) }] : []
			case "SetPartLayer":
			case "SetGiven":
				return op.value === null || !ADDRESS.test(op.value)
					? [op]
					: has(op.value)
						? [{ ...op, value: renamed(op.value) }]
						: []
			case "SetFont": {
				const { file, faces } = op
				if (![file ?? "", ...(faces?.files ?? []).map((each) => each.file)].every(has)) {
					return []
				}
				return [
					{
						...op,
						file: file === null ? null : renamed(file),
						...(faces === undefined
							? {}
							: {
									faces: {
										...faces,
										files: faces.files.map((each) => ({ ...each, file: renamed(each.file) })),
									},
								}),
					},
				]
			}
			case "SetLayer":
				return op.slot === "props" ? [{ ...op, value: renamed(op.value) }] : [op]
			default:
				return [op]
		}
	})

export const makeDuplicates = (
	sql: Sql,
	records: Records,
	docs: Docs,
	designs: Designs,
	whiteboards: Whiteboards,
	carry: Carry,
) => ({
	duplicate: (id: string, copy: string, actor: Actor, key: string) =>
		sql.atomically(() => {
			// sent again, it is the copy it already made
			const done = records.ran(`${key}:file`)
			const there = done === undefined ? undefined : docs.get(copy)
			if (there !== undefined) {
				return there
			}
			const from = docs.get(id)
			if (from === undefined) {
				throw refusal("NotFound")
			}
			if (from.kind === "doc") {
				throw refusal("NotAllowedHere", "A doc is copied with its text: use Duplicate in the doc.")
			}
			const made = docs.create(
				{
					id: copy,
					kind: from.kind,
					title: `${from.title.slice(0, TITLE_ROOM).trimEnd()} copy`,
					home: from.home,
					...(from.home === null ? { project: from.project } : {}),
					copyOf: id,
				},
				actor,
				`${key}:file`,
			)
			if (from.kind === "whiteboard") {
				const drawn = whiteboards.read(id)
				const changes: Array<WhiteboardChange> = []
				if (drawn.shapes.length > 0) {
					const { renamed } = carry(JSON.stringify(drawn.shapes), "doc", copy, actor)
					const shapes = drawn.shapes.map((shape) =>
						typeof shape["src"] === "string" ? { ...shape, src: renamed(shape["src"]) } : shape,
					)
					changes.push({ _tag: "Create", shapes })
				}
				if (Schema.is(Background)(drawn.background)) {
					changes.push({ _tag: "Background", background: drawn.background })
				}
				whiteboards.change(copy, changes, actor, `${key}:drawn`)
			} else {
				const drawn = wholeCanvasOps(designs.canvas(id), designs.canvas(copy), `${key}:`)
				const ops = withFiles(drawn, carry(JSON.stringify(drawn), "doc", copy, actor))
				for (let at = 0; at * CANVAS_OPS < ops.length; at += 1) {
					designs.change(
						copy,
						ops.slice(at * CANVAS_OPS, (at + 1) * CANVAS_OPS),
						actor,
						`${key}:part${at}`,
					)
				}
			}
			return docs.get(made.id) ?? made
		}),
})
export type Duplicates = ReturnType<typeof makeDuplicates>
