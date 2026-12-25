import worker from "../apps/app/worker.ts"
import { personAt } from "./StagePeople.ts"

// kira's app on a local stage, answered as whoever the address names: http://member.localhost:<port>
// is the member's kira, http://viewer.localhost:<port> the viewer's. It is the app's own worker, told
// who signed in the way a local run tells it (`ctx.access`), so what it answers is what that person
// would be answered. Only a local run declares it (alchemy.run.ts), and it answers no other host.

type Env = Parameters<typeof worker.fetch>[1] & {
	/** Who the stage's people are (StagePeople.ts, `peopleSetting`). */
	readonly PEOPLE?: string
	/** Where the stage's own app is, whose build tells an open page that its code changed. */
	readonly BUILD?: string
}

export default {
	fetch: (request: Request, env: Env): Promise<Response> => {
		const { hostname, pathname, search } = new URL(request.url)
		const email = personAt(hostname, env.PEOPLE)
		return email === undefined
			? Promise.resolve(
					Response.json({ error: "No person of this stage is called that." }, { status: 403 }),
				)
			: env.BUILD !== undefined &&
				  request.headers.get("upgrade") !== null &&
				  !pathname.startsWith("/api")
				? // the build's own line is the build's: a binding to the app reaches its worker, which has none
					fetch(new Request(`${env.BUILD}${pathname}${search}`, request))
				: worker.fetch(request, env, {
						access: { getIdentity: () => Promise.resolve({ email }) },
					})
	},
}
