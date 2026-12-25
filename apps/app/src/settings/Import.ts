import type { Html } from "effect/ui/html"
import { arrivingInside, lazyPage } from "../LazyPage.ts"
import { labels as wordsOf } from "../ui/uicontext/components/locale/labels.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { importLabels } from "./locale/en/import.ts"
import { header, part } from "./parts.ts"

const { t: say } = wordsOf(importLabels)

const ImportTracker = lazyPage("ImportTracker", () =>
	import("../ImportTracker.ts").then((module) => module.ImportTracker),
)

/** Bringing work in from another tracker, a docs export or a chat export. */
export const Import = <M>(h: Html.H<M>) =>
	h.div
		.attrs(sx(part.section))
		.children(
			...header(h, say(h, "settings.import.title"), say(h, "settings.import.lede")),
			h.div
				.attrs(sx(part.sections))
				.children(ImportTracker(h, { key: "import-tracker", fallback: arrivingInside(h) })),
		)
