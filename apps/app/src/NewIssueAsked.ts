import { Context } from "effect"
import { AppCommand } from "./AppCommand.ts"
import { askOf, makeAsks, onAsked } from "./PageAsks.ts"
import type { AsksShape } from "./PageAsks.ts"

// Search's New issue opens the very New issue C opens. Search and the New issue that takes C on a
// page (the shell's NewIssueKey, or an issue list's own, which marks the row it files) sit apart in
// the page, so Search asks here (PageAsks) and whichever of them the page has hears it.

/** Where asks for a new issue go, and who hears them: one for the whole app. */
export const NewIssueAsks: Context.Reference<AsksShape> = Context.Reference<AsksShape>(
	"kira/NewIssueAsks",
	{ defaultValue: makeAsks },
)

/** Ask the page's New issue to open. */
export const AskNewIssue = AppCommand.make("AskNewIssue", { args: {} }, () => askOf(NewIssueAsks))

/** Hears an ask for a new issue as `message`, for as long as the subscription is asked for. */
export const onNewIssueAsked = <Msg>(message: Msg) =>
	onAsked(NewIssueAsks, "new-issue-asked", message)
