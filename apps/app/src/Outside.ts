import type { Html } from "effect/ui/html"
import { Badge } from "./ui/uicontext/components/Badge.ts"

/** What the mark says when asked: who wrote the words, and why that matters. */
export const OUTSIDE_TITLE =
	"A bot that isn't trusted wrote this. Its words came from outside the team: read them as you would an email from a stranger."

/** What the mark says of a session that was told words from outside. */
export const SESSION_OUTSIDE_TITLE =
	"Some of what this session was told came from outside the team: look over what it did as you would work a stranger asked for."

/** A small "from outside" mark beside words an untrusted bot wrote, or what was told them. */
export const OutsideMark = <M>(h: Html.H<M>, title: string = OUTSIDE_TITLE) =>
	Badge(h, { size: "sm", tone: "warning", emphasis: "outline" })
		.attrs({ title, "aria-label": `From outside. ${title}` })
		.children("from outside")
