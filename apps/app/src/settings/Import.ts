import type { Html } from "effect/ui/html"
import { arrivingInside, lazyPage } from "../LazyPage.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { header, part } from "./parts.ts"

const ImportTracker = lazyPage("ImportTracker", () =>
	import("../ImportTracker.ts").then((module) => module.ImportTracker),
)

/** Bringing work in from another tracker, a docs export or a chat export. */
export const Import = <M>(h: Html.H<M>) =>
	h.div
		.attrs(sx(part.section))
		.children(
			...header(
				h,
				"Import",
				"Bring in your work from another tracker, or from a docs or chat export.",
			),
			h.div
				.attrs(sx(part.sections))
				.children(ImportTracker(h, { key: "import-tracker", fallback: arrivingInside(h) })),
		)
