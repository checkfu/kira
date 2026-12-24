import { Predicate } from "effect"
import type { Schema } from "effect"
import type { Command } from "./DoorSchemas.ts"

type JsonValue = Schema.Json

// What a person picks to add a step that does something in kira: an app, then one of its actions.
// Each action is one of the door's commands, named the way a person says it. The builder's picker,
// a step's card, the read view and a run's trace all take their words from here, so an action is
// said the same wherever it shows. The commands an automation may run are the engine's list; this
// is how each reads. Its marks, being pictures, are the app's (AutomationCatalog.ts).

/** The apps whose actions an automation can take, in the order the picker lists them. */
export const CATALOG_APPS = [
	{ key: "issues", name: "Issues" },
	{ key: "projects", name: "Projects" },
	{ key: "docs", name: "Docs" },
	{ key: "tables", name: "Tables" },
	{ key: "chat", name: "Chat" },
	{ key: "designs", name: "Designs" },
	{ key: "whiteboards", name: "Whiteboards" },
	{ key: "code", name: "Code" },
] as const
export type CatalogAppKey = (typeof CATALOG_APPS)[number]["key"]

/** One action: the command it runs, the app it belongs to, and its name. */
interface CatalogAction {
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
	action("docs", "DocCreate", "Create doc", "Create a doc"),
	action("docs", "DocWrite", "Write in a doc", "Write in a doc"),
	action("tables", "RowAdd", "Add a row", "Add a row to a table"),
	action("tables", "RowSet", "Set cells", "Set cells of a row"),
	action("tables", "RowArchive", "Archive a row", "Archive a row"),
	action("chat", "MessagePost", "Post a message", "Post a message"),
	action("designs", "DesignCreate", "Create design", "Create a design"),
	action("designs", "DesignCopyFile", "Copy design", "Copy a design"),
	action("designs", "DesignNameVersion", "Label a version", "Label a design's version"),
	action("whiteboards", "WhiteboardCreate", "Create whiteboard", "Create a whiteboard"),
	action("whiteboards", "WhiteboardCopyFile", "Copy whiteboard", "Copy a whiteboard"),
	action("code", "CodeStart", "Start a coding session", "Start a coding session"),
	action("code", "CodeSay", "Say something in a session", "Say something in a coding session"),
]

/** The actions of one app, in order. */
export const actionsOf = (app: CatalogAppKey): ReadonlyArray<CatalogAction> =>
	CATALOG.filter((each) => each.app === app)

/** The action a command is, if the catalog lists it. */
export const catalogAction = (command: string): CatalogAction | undefined =>
	CATALOG.find((each) => each.command === command)

/** The app of a catalog action. */
export const appOf = (each: CatalogAction) => CATALOG_APPS.find((app) => app.key === each.app)

/** The fields of an input that say most of what an action does, in the order one is reached for. */
const MAIN_FIELDS = ["title", "name", "body", "text", "prompt", "markdown", "description"] as const

const fieldText = (input: JsonValue, field: string): string | undefined => {
	const value = Predicate.hasProperty(input, field) ? input[field] : undefined
	return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined
}

/** The most of a field's text a line of words holds. */
const WORDS_MOST = 80

/**
 * What an action does, in one line: "Create an issue in Website: {{title}}". The line is the action's
 * own words, the project it names, and the first field that says what it is about, as written (a
 * field filled in at run time shows its template).
 */
export const actWords = (command: string, input: JsonValue): string => {
	const says = catalogAction(command)?.says ?? command
	const project = fieldText(input, "project")
	const main = MAIN_FIELDS.flatMap((field) => fieldText(input, field) ?? []).at(0)
	const line = main?.split("\n").at(0) ?? ""
	const about = line.length > WORDS_MOST ? `${line.slice(0, WORDS_MOST)}…` : line
	return `${says}${project === undefined ? "" : ` in ${project}`}${about === "" ? "" : `: ${about}`}`
}
