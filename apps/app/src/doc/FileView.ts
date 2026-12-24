import { Effect, Schema } from "effect"
import { Component, Mount } from "effect/ui"
import { Kept } from "../Kept.ts"
import type { KeptValue } from "../Kept.ts"

// How a person sees the list of designs, kept by this browser: a grid of small pictures, or rows.

export const FileView = Schema.Literals(["grid", "list"])
export type FileView = typeof FileView.Type

const DESIGNS_AS: KeptValue<FileView, FileView> = {
	key: "designs-view",
	where: "browser",
	as: Schema.fromJsonString(FileView),
	otherwise: "grid",
}

/** Reads what this browser keeps. */
export const ReadFileView = Mount.make("FileView.Read", {}, () =>
	Effect.flatMap(Effect.service(Kept), (store) => store.read(DESIGNS_AS)),
)

/** Keeps the choice from then on. */
export const KeepFileView = Mount.make(
	"FileView.Keep",
	{ args: { view: FileView } },
	(_, { view }) =>
		Effect.service(Kept).pipe(
			Effect.flatMap((store) => store.keep(DESIGNS_AS, view)),
			Effect.as(Component.noop),
		),
)
