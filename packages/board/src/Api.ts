export * from "./ApiShared.ts"
export * from "./ApiPeople.ts"
export * from "./ApiAutomation.ts"
export * from "./ApiPages.ts"
export * from "./ApiTalk.ts"
export * from "./ApiWork.ts"
import { PeopleCalls } from "./ApiPeople.ts"
import { AutomationCalls } from "./ApiAutomation.ts"
import { PageCalls } from "./ApiPages.ts"
import { TalkCalls } from "./ApiTalk.ts"
import { WorkCalls } from "./ApiWork.ts"

/**
 * What the screens ask the server, and what it answers. The server answers
 * each of these from the board; the screens call them through one typed
 * client. A command carries a `key` the caller makes up: sent again with the
 * same key, it runs once.
 */

/**
 * Every call a page or a bot may make. An answer only ever gains fields, and a field it gains
 * decodes to a default when missing (withDecodingDefaultKey): for a while after a deploy, a page
 * already on the new version still meets a Durable Object running the one before, and a field
 * it requires would leave that page empty.
 */
export const Api = PeopleCalls.merge(AutomationCalls, PageCalls, TalkCalls, WorkCalls)
