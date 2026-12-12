import type { Html } from "effect/ui/html"
import { ImportData } from "../ImportData.ts"
import { ImportTracker } from "../ImportTracker.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { header, part } from "./parts.ts"

/** Bringing work in: from another tracker, or from another Kira's export. */
export const Import = <M>(h: Html.H<M>) =>
	h.div
		.attrs(sx(part.section))
		.children(
			...header(h, "Import", "Bring in your work from another tracker, or another Kira's export."),
			h.div
				.attrs(sx(part.sections))
				.children(ImportTracker(h, { key: "import-tracker" }), ImportData(h, { key: "import" })),
		)
