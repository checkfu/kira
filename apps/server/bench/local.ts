/** What the bench scripts read from the command line and the environment. */
declare const process: {
	readonly argv: ReadonlyArray<string>
	readonly env: Readonly<Record<string, string | undefined>>
}

export const args: ReadonlyArray<string> = process.argv.slice(2)

/** Local dev signs every request in as this person. */
export const owner: string | undefined = process.env["KIRA_OWNER_EMAIL"]

/** Whether an address is this machine's: the only place a bench may write. */
export const isLocal = (origin: string) =>
	/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/u.test(origin)
