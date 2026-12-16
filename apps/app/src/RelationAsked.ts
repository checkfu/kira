import { Context } from "effect"
import { AppCommand } from "./AppCommand.ts"
import { askOf, makeAsks, onAsked } from "./PageAsks.ts"
import type { AsksShape } from "./PageAsks.ts"

// Search's Add relation… on an issue's page opens the very menu of ways to link that its ⋯ menu and
// its icon open: the issue's page hears the ask (PageAsks) and opens it.

/** Where asks to add a relation go, and who hears them: one for the whole app. */
export const RelationAsks: Context.Reference<AsksShape> = Context.Reference<AsksShape>(
	"kira/RelationAsks",
	{ defaultValue: makeAsks },
)

/** Ask the open issue's page to open its menu of ways to link. */
export const AskRelation = AppCommand.make("AskRelation", { args: {} }, () => askOf(RelationAsks))

/** Hears an ask to add a relation as `message`, for as long as the subscription is asked for. */
export const onRelationAsked = <Msg>(message: Msg) =>
	onAsked(RelationAsks, "relation-asked", message)
