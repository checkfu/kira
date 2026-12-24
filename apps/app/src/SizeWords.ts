/** A size in words: "40 B", "3 KB", "1 MB", "1.2 GB". */
export const bytesWords = (bytes: number): string =>
	bytes < 1024
		? `${bytes} B`
		: bytes < 1024 * 1024
			? `${Math.round(bytes / 1024)} KB`
			: bytes < 1024 ** 3
				? `${Math.round(bytes / 1024 ** 2)} MB`
				: `${(bytes / 1024 ** 3).toFixed(1)} GB`
