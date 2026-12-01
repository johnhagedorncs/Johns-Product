import "server-only";

import { z } from "zod";
import { parseStructuredResponse } from "@/lib/ai/client";
import { clampConnectionNote, genericGradDegree, sharedSchools, stripSchoolClaims } from "@/lib/draft-text";
import type { Job } from "@/lib/types";
import type { Profile } from "@/lib/profile";


export const LinkedInDraftSchema = z.object({
  personName: z.string(),
  linkedinUrl: z.string(),
  sharedHook: z.string(),
  rankReason: z.string(),
  subject: z.string(),
  connectionNote: z.string(),
});

/** The model's draft plus the looked-up email it is addressed to. */
export type LinkedInDraft = z.infer<typeof LinkedInDraftSchema> & { email?: string };

/** Who the email goes to, as the email lookup matched them. */
export type DraftRecipient = { name: string; title: string; company: string; email: string; linkedinUrl: string };

const NameSchema = z.object({ name: z.string() });

/** Their full name from a pasted LinkedIn profile ("" if it isn't there). */
export async function nameFromPaste(pastedProfile: string): Promise<string> {
  const parsed = await parseStructuredResponse({
    modelTier: "fast",
    schema: NameSchema,
    schemaName: "profile_name",
    input: `What is the full name of the person whose LinkedIn profile this is? Ignore names of people in "People also viewed", recommendations, or the viewer. Return "" if unclear.

"""
${pastedProfile.slice(0, 4000)}
"""`,
  });
  return parsed.name.trim();
}

const MESSAGE_TEMPLATE = `Hi {their first name},

I hope your week is going well! My name is {your full name}. I'm a recent {your undergrad} grad from {your school} and am now a master's student there. I saw that you're also a {school nickname, e.g. Gaucho} and wanted to reach out.

I noticed that you {one specific arc from their profile — e.g. went from frontend engineering to product and now lead engineering programs}, which is the mix of technical + business work I'm hoping to build a career around. I'm looking for {target roles} in {your target city} after I graduate, and {company}'s {city/office if known} is one of my top choices!

I know you're busy, but if you'd be open to a 15-20 minute chat, I'd really like to hear {two or three concrete topics from their role/team, woven into one sentence}.

Thank you for your time, and I hope to hear back soon!

Best,
{your full name}
LinkedIn
{phone from resume if present, else omit the line}`;

export async function draftFromLinkedInPaste(
  job: Job,
  profile: Profile,
  resumeText: string,
  pastedProfile: string,
  recipient: DraftRecipient
): Promise<LinkedInDraft> {
  const shared = sharedSchools(resumeText, `${pastedProfile}\n${recipient.title}`);
  const schoolRule =
    shared.length > 0
      ? `Shared school confirmed from their profile: ${shared.join(", ")}. You may mention it.`
      : `Nothing we know about the recipient shows they attended the candidate's school. Do NOT say or imply they went there (no "also a Gaucho", "fellow alum", "saw you're also a…"). Leave that sentence out entirely and open with why you're reaching out about their team.`;
  const parsed = await parseStructuredResponse({
    modelTier: "smart",
    schema: LinkedInDraftSchema,
    schemaName: "linkedin_outreach",
    input: `Draft outreach from ${profile.name || "the candidate whose resume is below"} to the person in the pasted LinkedIn profile. The candidate sends it themselves.

Candidate resume:
"""
${resumeText.slice(0, 6000)}
"""

Candidate profile (use for location and school when resume is thin):
Name: ${profile.name || "the name at the top of the resume"}
School: ${profile.school || "from resume"}
Career stage: ${profile.level === "experienced" ? "experienced professional (not a student)" : "student or recent grad"}
Target roles: ${profile.targetRoles.join(", ")}
Target location: ${profile.location}
Pitch: ${profile.pitch}

Role they applied to (or are applying to today):
${job.company} — ${job.title} in ${job.location}
${(job.description || "").slice(0, 3000)}

Recipient (the email goes to ${recipient.email}):
${recipient.name}${recipient.title ? ` — ${recipient.title}` : ""}${recipient.company ? ` at ${recipient.company}` : ""}

Pasted LinkedIn profile:
"""
${pastedProfile.slice(0, 8000)}
"""

School rule: ${schoolRule}

Return:
- personName: the recipient's name above.
- linkedinUrl: their linkedin.com/in URL if it appears in the paste, else "".
- subject: a short, specific email subject line (under 70 characters), e.g. "UCSB grad interested in {company}'s {team}". No clickbait.
- sharedHook: the single strongest real overlap (same school, past employer, group, team, or tech) — "" if none. Never invent one.
- rankReason: one line on why this person is worth a note for this role.
- connectionNote: the email they will send, following this structure (personalize every bracket; skip school paragraphs if there is no real shared school). Sign it with the candidate's own name from the resume, never anyone else's. If the candidate is in a graduate program, call it "a master's student" (or "a PhD student") without naming the degree or program (no "M.S.", "MTM", "Master of …"). If the candidate is an experienced professional rather than a student, replace the student intro with their current role and field (from the resume) and drop "after I graduate". Use plain text with line breaks between paragraphs. No "pick your brain", no referral ask yet. At most 4000 characters.

Template to follow:
${MESSAGE_TEMPLATE}`,
  });
  const note = genericGradDegree(shared.length > 0 ? parsed.connectionNote : stripSchoolClaims(parsed.connectionNote));
  const hook = shared.length > 0 || !/school|universit|college|gaucho|alum|ucsb/i.test(parsed.sharedHook) ? parsed.sharedHook : "";
  return {
    ...parsed,
    sharedHook: hook,
    personName: recipient.name || parsed.personName,
    linkedinUrl: recipient.linkedinUrl || parsed.linkedinUrl,
    email: recipient.email,
    connectionNote: clampConnectionNote(note),
  };
}
