import { PAGE_TITLE_PATH, PageTitled } from "@kira/board/PageTitle"
import { Effect, Schema } from "effect"
import { HttpBody, HttpClient, HttpClientResponse } from "effect/http"
import { Command } from "effect/ui"

/** Asks the server what a web page calls itself. Null when it has no title or could not be read. */
export class ReadPageTitle extends Command.Service<ReadPageTitle>()("kira/ReadPageTitle", {
	args: { url: Schema.String },
	success: Schema.NullOr(Schema.String),
	error: Schema.Never,
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const http = (yield* HttpClient.HttpClient).pipe(HttpClient.filterStatusOk)
			return ({ url }) =>
				http
					.post(PAGE_TITLE_PATH, { body: HttpBody.jsonUnsafe({ url }) })
					.pipe(
						Effect.flatMap(HttpClientResponse.schemaBodyJson(PageTitled)),
						Effect.match({ onSuccess: ({ title }) => title, onFailure: () => null }),
					)
		}),
	)
}
