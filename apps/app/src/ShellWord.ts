export const shellWord = (value: string): string =>
	/^[a-zA-Z0-9_.:-][a-zA-Z0-9_./:-]*$/u.test(value)
		? value
		: `'${value.replaceAll("'", String.raw`'\''`)}'`
