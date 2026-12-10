import * as Cloudflare from "@alchemy.run/cloudflare"
import * as Config from "effect/Config"
import * as Effect from "effect/Effect"
import { HttpServerResponse } from "effect/http"

// Cloudflare Access signs the person in before a request reaches the Worker, and signs them out at
// this path. Alchemy creates the Access application with the Worker.
const SIGN_OUT = "/cdn-cgi/access/logout"

const escape = (text: string) =>
	text
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")

const page = (email: string) => `<!doctype html>
<html lang="en">
	<head>
		<meta charset="utf-8" />
		<meta name="viewport" content="width=device-width, initial-scale=1" />
		<meta name="color-scheme" content="light dark" />
		<title>Kira</title>
	</head>
	<body style="font-family: system-ui, sans-serif; margin: 3rem">
		<h1>Hello, world</h1>
		<p>Signed in as ${escape(email)}.</p>
		<p><a href="${SIGN_OUT}">Sign out</a></p>
	</body>
</html>
`

// What the Worker answers: hello, to the person Access signed in.
const fetch = Effect.gen(function* () {
	const access = yield* Cloudflare.Access.Context
	const identity = access === undefined ? undefined : yield* access.getIdentity()
	if (identity?.email === undefined) {
		return HttpServerResponse.text("Sign in through Cloudflare Access.", { status: 401 })
	}
	return HttpServerResponse.html(page(identity.email))
}).pipe(
	Effect.catchTag("WorkerAccessIdentityError", () =>
		Effect.succeed(HttpServerResponse.text("Could not read who you are.", { status: 401 })),
	),
)

export default class AppWorker extends Cloudflare.Worker<AppWorker>()(
	"App",
	Effect.gen(function* () {
		const owner = yield* Config.String("KIRA_OWNER_EMAIL")
		return {
			main: import.meta.url,
			env: { KIRA_OWNER_EMAIL: owner },
			access: { policies: [{ decision: "allow", include: [{ email: owner }] }] },
			dev: { access: { identity: { email: owner } } },
		}
	}),
	Effect.succeed({ fetch }),
) {}
