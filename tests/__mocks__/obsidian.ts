/** Minimal runtime stub for Vitest (the `obsidian` npm package is types-only). */
export class Notice {
	message: unknown;
	timeout?: number;

	constructor(message: unknown, timeout?: number) {
		this.message = message;
		this.timeout = timeout;
	}

	hide(): void {}
}
