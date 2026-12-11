import type { Html } from "effect/ui/html"
import { Badge } from "./ui/uicontext/components/Badge.ts"

/** What the mark says when asked: who wrote the words, and why that matters. */
export const OUTSIDE_TITLE =
	"An agent that isn't trusted wrote this. Its words came from outside the team: read them as you would an email from a stranger."

/** A small "from outside" mark beside words an untrusted agent wrote. */
export const OutsideMark = <M>(h: Html.H<M>) =>
	Badge(h, { size: "sm", tone: "warning", emphasis: "outline" })
		.attrs({ title: OUTSIDE_TITLE, "aria-label": `From outside. ${OUTSIDE_TITLE}` })
		.children("from outside")
