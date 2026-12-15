import type { Command } from "@kira/board/DoorSchemas"
import type { IconName } from "./ui/uicontext/components/icons/paths.ts"

// What a person picks to add a step that does something in Kira: an app, then one of its actions.
// Each action is one of the door's commands, named the way a person says it. The builder's picker,
// a step's card and the read view all take their words and marks from here, so an action is said the
// same wherever it shows. The commands an automation may run are the engine's list; this is how
// each reads.

/** The apps whose actions an automation can take, in the order the picker lists them. */
export const CATALOG_APPS = [
	{ key: "issues", name: "Issues", icon: "issues" },
	{ key: "projects", name: "Projects", icon: "cube" },
	{ key: "docs", name: "Docs", icon: "doc" },
	{ key: "chat", name: "Chat", icon: "chat" },
	{ key: "designs", name: "Designs", icon: "palette" },
	{ key: "whiteboards", name: "Whiteboards", icon: "shapes" },
	{ key: "code", name: "Code", icon: "branch" },
	{ key: "bots", name: "Bots", icon: "bot" },
] as const satisfies ReadonlyArray<{
	readonly key: string
	readonly name: string
	readonly icon: IconName
}>
export type CatalogAppKey = (typeof CATALOG_APPS)[number]["key"]

/** One action: the command it runs, the app it belongs to, and its name. */
export interface CatalogAction {
	readonly command: Command
	readonly app: CatalogAppKey
	/** as the picker lists it: "Create issue" */
	readonly name: string
	/** what the step does, begun for the words that follow it: "Create an issue" */
	readonly says: string
}

const action = (
	app: CatalogAppKey,
	command: Command,
	name: string,
	says: string,
): CatalogAction => ({ app, command, name, says })

/** Every action, by app in the picker's order, then in the order a person reaches for them. */
export const CATALOG: ReadonlyArray<CatalogAction> = [
	action("issues", "IssueFile", "Create issue", "Create an issue"),
	action("issues", "IssueRename", "Rename issue", "Rename an issue"),
	action("issues", "IssueDescribe", "Change description", "Change an issue's description"),
	action("issues", "IssueSetStatus", "Set status", "Set an issue's status"),
	action("issues", "IssueSetPriority", "Set priority", "Set an issue's priority"),
	action("issues", "IssueSetDue", "Set due date", "Set an issue's due date"),
	action("issues", "IssueAssign", "Assign", "Assign an issue"),
	action("issues", "IssueDelegate", "Hand to a bot", "Hand an issue to a bot"),
	action("issues", "IssueSetLabels", "Set labels", "Set an issue's labels"),
	action("issues", "IssueSetProject", "Move to a project", "Move an issue to a project"),
	action("issues", "IssueArchive", "Archive issue", "Archive an issue"),
	action("projects", "ProjectCreate", "Create project", "Create a project"),
	action("projects", "ProjectSetStatus", "Set status", "Set a project's status"),
	action("projects", "ProjectPostUpdate", "Post an update", "Post an update on a project"),
	action("docs", "DocCreate", "Create doc", "Create a doc"),
	action("docs", "DocWrite", "Write in a doc", "Write in a doc"),
	action("chat", "MessagePost", "Post a message", "Post a message"),
	action("designs", "DesignCreate", "Create design", "Create a design"),
	action("whiteboards", "WhiteboardCreate", "Create whiteboard", "Create a whiteboard"),
	action("code", "CodeStart", "Start a coding session", "Start a coding session"),
	action("code", "CodeSay", "Say something in a session", "Say something in a coding session"),
	action("bots", "TaskAdd", "Give a bot a task", "Give a bot a task"),
]

/** The actions of one app, in order. */
export const actionsOf = (app: CatalogAppKey): ReadonlyArray<CatalogAction> =>
	CATALOG.filter((each) => each.app === app)

/** The action a command is, if the catalog lists it. */
export const catalogAction = (command: string): CatalogAction | undefined =>
	CATALOG.find((each) => each.command === command)

/** The app of a catalog action. */
export const appOf = (each: CatalogAction) => CATALOG_APPS.find((app) => app.key === each.app)
