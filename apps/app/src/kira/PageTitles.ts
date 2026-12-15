import { PAGE_TITLE_PATH, PageTitled } from "@kira/board/PageTitle"
import { Effect, Schema } from "effect"
import { HttpBody, HttpClient, HttpClientResponse } from "effect/http"
import { AppCommand } from "../AppCommand.ts"

/** Nothing is known of a page that could not be read: no title, and no way to show it. */
const UNREAD: PageTitled = { title: null, frame: null }

/** Asks the server what a web page calls itself, and what address shows it in a frame. */
export class ReadWebPage extends AppCommand.Service<ReadWebPage>()("kira/ReadWebPage", {
	args: { url: Schema.String },
	success: PageTitled,
	error: Schema.Never,
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = (yield* HttpClient.HttpClient).pipe(HttpClient.filterStatusOk)
			return ({ url }) =>
				http.post(PAGE_TITLE_PATH, { body: HttpBody.jsonUnsafe({ url }) }).pipe(
					Effect.flatMap(HttpClientResponse.schemaBodyJson(PageTitled)),
					Effect.orElseSucceed(() => UNREAD),
				)
		}),
	)
}
