import type { Html } from "effect/ui/html"
import { arrivingInside, lazyPage } from "../LazyPage.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { header, part } from "./parts.ts"

const ImportData = lazyPage("ImportData", () =>
	import("../ImportData.ts").then((module) => module.ImportData),
)
const ImportTracker = lazyPage("ImportTracker", () =>
	import("../ImportTracker.ts").then((module) => module.ImportTracker),
)

/** Bringing work in: from another tracker, or from another Kira's export. */
export const Import = <M>(h: Html.H<M>) =>
	h.div
		.attrs(sx(part.section))
		.children(
			...header(h, "Import", "Bring in your work from another tracker, or another kira's export."),
			h.div
				.attrs(sx(part.sections))
				.children(
					ImportTracker(h, { key: "import-tracker", fallback: arrivingInside(h) }),
					ImportData(h, { key: "import", fallback: arrivingInside(h) }),
				),
		)
