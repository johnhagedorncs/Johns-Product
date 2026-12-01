import { hookAliases, resumeHooks } from "@/lib/resume-hooks";
const CONNECTION_NOTE_MAX = 4000;

export function clampConnectionNote(note: string): string {
  return note.trim().slice(0, CONNECTION_NOTE_MAX);
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "");
  return letters.join("") || "?";
}

/**
 * Schools on the resume that also appear in what we know about the recipient.
 * The draft may only claim a shared school ("also a Gaucho") when this finds one.
 */
export function sharedSchools(resumeText: string, recipientText: string): string[] {
  const haystack = recipientText.toLowerCase();
  return resumeHooks(resumeText).schools.filter((school) =>
    hookAliases(school).some((alias) => alias.length >= 3 && haystack.includes(alias.toLowerCase()))
  );
}

const SHARED_SCHOOL_CLAIM =
  /\b(?:you(?:'|’)re also an?|you are also an?|fellow|you also (?:went to|attended|studied at)|we both (?:went to|attended|studied at)|as a fellow)\b|\bgaucho/i;

/** Drops any sentence that claims a shared school we couldn't confirm. */
export function stripSchoolClaims(text: string): string {
  return text
    .split(/\n/)
    .map((paragraph) =>
      paragraph
        .split(/(?<=[.!?])\s+/)
        .filter((sentence) => !SHARED_SCHOOL_CLAIM.test(sentence))
        .join(" ")
    )
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");
}

/** "getting my M.S. in Technology Management" / "pursuing a Master of Technology Management (MTM)" etc. */
const GRAD_DEGREE =
  /\b(?:am\s+)?(?:now\s+)?(?:getting|pursuing|earning|completing|working (?:on|toward|towards))\s+(?:my|an?|the)\s+(?:M\.?S\.?|M\.?A\.?|M\.?Eng\.?|MBA|MTM|master(?:'|’)?s|masters|Master of [A-Z][\w&\s]*?)(?:\s+degree)?(?:\s+(?:in|of)\s+[A-Z][\w&\s]*?)?(?:\s*\([A-Z]{2,6}\))?(?=\s+(?:there|at|from|program)\b|[.,;!])/g;

/** Says "a master's student" instead of naming the program the resume lists. */
export function genericGradDegree(text: string): string {
  return text.replace(GRAD_DEGREE, (match) => (/^am\b/i.test(match) ? "am now a master's student" : "now a master's student"));
}
