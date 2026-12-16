/** A count and what it counts, said in its number: "1 row", "3 rows", "2 replies". */
export const plural = (count: number, one: string, many = `${one}s`) =>
	`${count} ${count === 1 ? one : many}`
