
import { sharedSchools, stripSchoolClaims } from "@/lib/draft-text";
import { describe as describeSchool, expect as expectSchool, it as itSchool } from "vitest";

describeSchool("shared-school claims", () => {
  const resume = "John Hagedorn\nUniversity of California, Santa Barbara\nB.S. in Computer Engineering June 2026";

  itSchool("only confirms a school the recipient's profile actually shows", () => {
    expectSchool(sharedSchools(resume, "Software Engineer at Google. Education: UC Santa Barbara")).toEqual(["UCSB"]);
    expectSchool(sharedSchools(resume, "Software Engineer at Google. Education: Stanford University")).toEqual([]);
  });

  itSchool("drops an unconfirmed 'also a Gaucho' sentence and keeps the rest", () => {
    const note =
      "Hi Ankur,\n\nI hope your week is going well! My name is John Hagedorn. I'm a recent Computer Engineering grad from UC Santa Barbara. I saw that you're also a Gaucho and wanted to reach out.\n\nBest,\nJohn";
    const cleaned = stripSchoolClaims(note);
    expectSchool(cleaned).not.toMatch(/Gaucho/);
    expectSchool(cleaned).toContain("I'm a recent Computer Engineering grad from UC Santa Barbara.");
    expectSchool(cleaned).toContain("Best,\nJohn");
  });
});

import { genericGradDegree } from "@/lib/draft-text";

describeSchool("grad degree wording", () => {
  itSchool("replaces the named master's program with 'a master's student'", () => {
    const want = "I'm a recent Computer Engineering grad from UC Santa Barbara and am now a master's student there.";
    expectSchool(
      genericGradDegree("I'm a recent Computer Engineering grad from UC Santa Barbara and am now getting my M.S. in Technology Management there.")
    ).toBe(want);
    expectSchool(
      genericGradDegree("I'm a recent Computer Engineering grad from UC Santa Barbara and am now pursuing a Master of Technology Management (MTM) there.")
    ).toBe(want);
    expectSchool(genericGradDegree(want)).toBe(want);
  });
});
