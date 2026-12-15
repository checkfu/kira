import type { Html } from "effect/ui/html"
import { AppRoute } from "./routes.ts"
import { ButtonLink } from "./ui/uicontext/components/Button.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"

// The one honest next step on a page that has nothing to list yet: Bots, Deploys and Inbox. It
// is the kit's empty state with one link: to the README where the way is written, or to the page
// where what lands here begins.

/** The README on the code host, where the people who run Kira find how it is set up. */
export const README = "https://github.com/checkfu/kira"

/** The parts of the README that an empty page points to, by the address of their heading. */
export const README_PART = {
	agentService: "agent-service-hosted-sessions-and-bots",
	whenSomethingFails: "when-something-fails",
} as const

export const readmeAt = (part: (typeof README_PART)[keyof typeof README_PART]) =>
	`${README}#${part}`

/** What Bots says before any bot has done anything, and where bots come from. */
export const EMPTY_BOTS = {
	title: "No bot has changed anything yet",
	hint: "What each bot changes shows here, a day at a time. Open one to see every change and put back any of them. Bots run on the agent service, or are apps you connect.",
	art: "statuses",
	next: "How bots are set up",
} as const

/** What Deploys says before a Worker has been seen, and what fills it. */
export const EMPTY_DEPLOYS = {
	title: "No deploys seen yet",
	hint: "A Worker that names Kira's collector as a tail consumer shows its deploys here as they start to serve.",
	art: "statuses",
	next: "How a Worker is connected",
} as const

/** The words and the one link of an empty page: a way into the README, opened in its own tab. */
export const EmptyReadme = <M>(
	h: Html.H<M>,
	empty: {
		readonly title: string
		readonly hint: string
		readonly art: "statuses"
		readonly next: string
	},
	part: (typeof README_PART)[keyof typeof README_PART],
) =>
	EmptyState(h, {
		title: empty.title,
		hint: empty.hint,
		art: empty.art,
		density: "compact",
		actions: ButtonLink(h, readmeAt(part), { size: "sm", emphasis: "ghost" })
			.attrs({ target: "_blank", rel: "noopener noreferrer" })
			.children(empty.next),
	})

/** Where what lands in the Inbox begins: the issues people are given and follow. */
export const INBOX_NEXT = "Open issues"
export const inboxNextHref = () => AppRoute.Issues.href()
