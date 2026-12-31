/** The sentence in an error. Anything can be thrown, also what is not an Error. */
export const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
