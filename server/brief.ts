const ENOUGH = 60;
const MAX = 200;

/** "TOUR MARESIA", "Do Pomar ao Prato." and the like: a heading, not a description. */
function isHeading(paragraph: string): boolean {
  const letters = paragraph.replace(/\P{L}/gu, "");
  const capitals = paragraph.replace(/\P{Lu}/gu, "").length;
  return paragraph.length < 40 || (paragraph.length < 90 && capitals > letters.length * 0.6);
}

const tidy = (text: string) =>
  text
    .replace(/\[(estreia[^\]]*|esgotado)\]/gi, "")
    .replace(/\s+/g, " ")
    .trim();

/**
 * What an event is about, in one or two sentences of the venue's own words. The listing's summary
 * is used when it says enough. A short one ("Um filme de Marco Martins.") is kept, followed by the
 * start of the full text.
 */
export function briefOf(summary: string | null, description: string | null): string | null {
  const short = tidy(summary ?? "");
  const paragraphs = (description ?? "")
    .split(/\n{2,}/)
    .map(tidy)
    .filter(Boolean);
  while (paragraphs.length > 1 && isHeading(paragraphs[0] ?? "")) paragraphs.shift();
  const body = paragraphs.join(" ");
  const text =
    short.length >= ENOUGH || !body ? short : body === short ? body : `${short} ${body}`.trim();
  if (!text) return null;

  let brief = "";
  for (const sentence of text.split(/(?<=[.!?…]["”»]?)\s+(?=["“«]?[\p{Lu}\d])/u)) {
    if (brief && (brief.length >= ENOUGH || brief.length + sentence.length > MAX)) break;
    brief = `${brief} ${sentence}`.trim();
  }
  // A director's name alone does not say what the film is about, so a long plot is cut instead.
  if (brief.length < ENOUGH && text.length > MAX) brief = text;
  // The quotation may close long after the part that is kept.
  if (/^["“«][^"”»]*$/.test(brief)) brief = brief.slice(1);
  if (brief.length <= MAX) return brief;
  return `${brief.slice(0, MAX).replace(/[\s,;:.]*\s\S*$/, "")}...`;
}
