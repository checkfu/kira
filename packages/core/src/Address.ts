import { ISSUE_PREFIX } from "./Workspace.ts"

/**
 * Where an issue lives in the app: by its key, never its title, so a link
 * outlives every rename. The app routes this pattern, and the door links each
 * issue it answers with to it.
 */
export const ISSUE_ROUTE = "/issue/:key"

/** Where a project lives in the app, by its id: its name can change. */
export const PROJECT_ROUTE = "/project/:id"

export const issuePath = (number: number) =>
	ISSUE_ROUTE.replace(":key", `${ISSUE_PREFIX}-${number}`)

export const projectPath = (id: string) => PROJECT_ROUTE.replace(":id", id)

/**
 * The header the door's worker names the app's origin in, so what the server
 * answers an agent with links into the app the agent's person signs in to.
 */
export const APP_URL_HEADER = "x-kira-app-url"
