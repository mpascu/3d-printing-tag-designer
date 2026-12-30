/** A colour with some of another mixed in, for the edges and shadows of a drawn tag. `share` is how much of the first is left, in percent. */
export const mix = (colour: string, share: number, other: string): string => `color-mix(in srgb, ${colour} ${share}%, ${other})`;
