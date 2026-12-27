import type { Board } from "./Board.ts"
import type { Dashboard } from "./Dashboards.ts"
import type { DoorCall } from "./DoorSchemas.ts"
import type { DashboardHit, DashboardInFull, QuestionAnswered } from "./DoorSchemasReads.ts"
import { questionOf } from "./Questions.ts"
import type { Answer, QuestionAsked } from "./Questions.ts"
import { refusal } from "./Refused.ts"

// Dashboards, and the questions their charts ask, as an agent at the door reads them: with the
// board's own reads, so an agent and a page count the same. The lake has columns only, no message
// and no description (DoorDashboards.test.ts holds it to that), and only people write a dashboard's own
// words, so none of this is outside text. Making and changing one stays a person's.

/** How many dashboards a search lists. */
const DASHBOARDS_FOUND = 20
/** The most rows of one chart a dashboard answers with. */
export const CHART_ROWS_MOST = 100

const rowOf = ({ label, series, value, unpriced }: Answer) => ({
	label,
	...(series === null ? {} : { series }),
	value,
	...(unpriced === 0 ? {} : { unpriced }),
})

const hitOf = ({ id, title }: Dashboard, call: DoorCall): DashboardHit => ({
	id,
	title,
	url: call.link(`/dashboard/${id}`),
})

export const makeDoorDashboards = (board: Board) => {
	const named = (name: string): Dashboard => {
		const byId = board.dashboards.get(name)
		if (byId !== undefined) {
			return byId
		}
		const asked = name.trim().toLowerCase()
		const found = board.dashboards.list().filter(({ title }) => title.toLowerCase() === asked)
		const [one] = found
		if (one === undefined) {
			throw refusal("NotFound", "There's no such dashboard. Search lists them.")
		}
		if (found.length > 1) {
			throw refusal(
				"BadInput",
				`${found.length} dashboards are named ${name}. Name one by its id: ${found.map(({ id }) => id).join(", ")}.`,
			)
		}
		return one
	}
	return {
		/** Those whose titles hold the words, or the newest with none. */
		found: (words: string, archived: boolean, call: DoorCall): ReadonlyArray<DashboardHit> =>
			[...board.dashboards.list(), ...(archived ? board.dashboards.list(true) : [])]
				.filter(({ title }) => title.toLowerCase().includes(words.toLowerCase()))
				.slice(0, DASHBOARDS_FOUND)
				.map((dashboard) => hitOf(dashboard, call)),

		inFull: (name: string, call: DoorCall, offset = 0): DashboardInFull => {
			const dashboard = named(name)
			return {
				...hitOf(dashboard, call),
				description: dashboard.description,
				...(dashboard.archived ? { archived: true } : {}),
				charts: board.dashboards
					.answered(dashboard, call.actor.at, offset)
					.map(({ title, question, answers, failed }) => ({
						title,
						question,
						rows: answers.slice(0, CHART_ROWS_MOST).map(rowOf),
						...(answers.length > CHART_ROWS_MOST ? { more: true as const } : {}),
						...(failed === null ? {} : { failed }),
					})),
			}
		},

		ask: (asked: QuestionAsked, call: DoorCall, offset = 0): QuestionAnswered => {
			const question = questionOf(asked)
			const rows = board.ask(question, call.actor.at, offset).map(rowOf)
			return { rows, ...(rows.length === question.limit ? { full: true as const } : {}) }
		},
	}
}
