import type { FrameIconName } from "./ui/uicontext/components/AppFrame.ts"
import {
	AppRoute,
	automationsHref,
	chatHref,
	codeHref,
	designsHref,
	whiteboardsHref,
	docsHref,
	inboxHref,
} from "./routes.ts"

/** The app's sections: each has a button in the rail and its own sidebar. */
export type Section =
	| "home"
	| "inbox"
	| "docs"
	| "designs"
	| "whiteboards"
	| "chat"
	| "code"
	| "automations"
	| "bots"

/** The sections in the rail's order: the name, where its button goes, and its icon. */
export const SECTIONS: ReadonlyArray<{
	readonly id: Section
	readonly label: string
	readonly href: string
	/** "home" is drawn by the rail; the rest are the frame's icons */
	readonly icon: "home" | FrameIconName
}> = [
	{ id: "home", label: "Home", href: AppRoute.print(AppRoute.Issues()), icon: "home" },
	{ id: "inbox", label: "Inbox", href: inboxHref("all"), icon: "inbox" },
	{ id: "docs", label: "Docs", href: docsHref(), icon: "doc" },
	{ id: "designs", label: "Designs", href: designsHref(), icon: "palette" },
	{ id: "whiteboards", label: "Whiteboards", href: whiteboardsHref(), icon: "shapes" },
	{ id: "chat", label: "Chat", href: chatHref(), icon: "chat" },
	{ id: "code", label: "Code", href: codeHref(), icon: "terminal" },
	{ id: "automations", label: "Automations", href: automationsHref(), icon: "flow" },
	{ id: "bots", label: "Bots", href: AppRoute.print(AppRoute.BotsYours()), icon: "bot" },
]

/**
 * What a phone's bottom bar keeps, beside Search and More: a handful a thumb reaches, as a phone's
 * tab bar holds. The rest, Settings and the account are listed in More's sheet.
 */
export const ON_THE_BAR: ReadonlySet<Section> = new Set(["home", "inbox", "chat"])
