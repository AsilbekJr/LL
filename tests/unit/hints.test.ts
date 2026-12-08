import { describe, expect, it } from "vitest";
import { gradeWithHints, hintForm, letterCount, maskAnswer, REVEAL_STEP } from "@/lib/text/hints";

const plain = (s: string) => s.replace(/ /g, "");

describe("hintForm", () => {
  it("drops parenthesised parts and alternatives", () => {
    expect(hintForm("postpone (sth), delay")).toBe("postpone");
    expect(hintForm("give up")).toBe("give up");
  });
});

describe("maskAnswer", () => {
  it("step 1 shows the first letter of each word", () => {
    expect(plain(maskAnswer("postpone", 1))).toBe("p_______");
    expect(plain(maskAnswer("give up", 1))).toBe("g___   u_");
  });
  it("step 2 shows about half of each word", () => {
    expect(plain(maskAnswer("postpone", 2))).toBe("post____");
    expect(plain(maskAnswer("go", 2))).toBe("g_");
  });
  it("keeps apostrophes and hyphens", () => {
    expect(plain(maskAnswer("well-known", 1))).toBe("w___-_____");
    expect(plain(maskAnswer("don't", 1))).toBe("d__'_");
  });
  it("reveal step shows the whole answer", () => {
    expect(maskAnswer("postpone (sth)", REVEAL_STEP)).toBe("postpone");
  });
  it("step 0 hides everything", () => {
    expect(plain(maskAnswer("cat", 0))).toBe("___");
  });
});

describe("letterCount", () => {
  it("counts letters only", () => {
    expect(letterCount("give up")).toBe(6);
    expect(letterCount("well-known")).toBe(9);
  });
});

describe("gradeWithHints", () => {
  it("no help keeps the normal grade", () => {
    expect(gradeWithHints("correct", 0)).toBe("good");
    expect(gradeWithHints("typo", 0)).toBe("hard");
  });
  it("one hint is hard", () => {
    expect(gradeWithHints("correct", 1)).toBe("hard");
    expect(gradeWithHints("typo", 1)).toBe("hard");
  });
  it("two or more hints, or wrong, is again", () => {
    expect(gradeWithHints("correct", 2)).toBe("again");
    expect(gradeWithHints("correct", 3)).toBe("again");
    expect(gradeWithHints("wrong", 0)).toBe("again");
  });
});
