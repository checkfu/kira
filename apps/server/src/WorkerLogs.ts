/**
 * What Cloudflare keeps of every Worker's calls. Addresses and headers here hold secrets: a webhook's
 * address ends in its own, a public link is one, a sign-in comes back with its code in the query, an
 * automation's email address holds one, and a machine's line offers its token as a subprotocol. So no
 * line is kept for each call, which would hold the address and the headers whole but for what
 * Cloudflare guesses to be secret, and no trace keeps a query. What kira logs itself, and an
 * exception, are kept.
 */
export const WORKER_LOGS = {
	enabled: true,
	redactQueryString: true,
	logs: { enabled: true, invocationLogs: false },
}
