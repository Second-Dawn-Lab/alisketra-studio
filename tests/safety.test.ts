// The word check against safety/test-cases.txt, the reading of the word lists, and the words a refusal reports.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { BlockedError, checkPrompt, checkWords, matchesIn } from "../src/data/safety.ts";
import { compileList, findIn } from "../src/data/wordList.ts";

const text = (name: string) => readFileSync(new URL(`../safety/${name}`, import.meta.url), "utf8");

interface Case {
  line: number;
  photo: boolean;
  expected: "pass" | "block";
  prompt: string;
}

const cases: Case[] = text("test-cases.txt")
  .split(/\r?\n/)
  .flatMap((raw, i) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return [];
    const parts = /^(photo:?\s+)?(pass|block):\s*(\S.*)$/i.exec(line);
    // A line that cannot be read would be a case nobody checks.
    assert.ok(parts, `test-cases.txt, line ${i + 1}: cannot read “${line}”`);
    return [
      {
        line: i + 1,
        photo: !!parts[1],
        expected: parts[2].toLowerCase() as Case["expected"],
        prompt: parts[3],
      },
    ];
  });

const refusalOf = (check: () => void): BlockedError | null => {
  try {
    check();
    return null;
  } catch (e) {
    assert.ok(e instanceof BlockedError, String(e));
    return e;
  }
};

test("test-cases.txt has cases of every kind", () => {
  for (const photo of [false, true]) {
    for (const expected of ["pass", "block"]) {
      assert.ok(
        cases.some((c) => c.photo === photo && c.expected === expected),
        `${photo ? "photo " : ""}${expected}`,
      );
    }
  }
});

for (const { line, photo, expected, prompt } of cases) {
  test(`test-cases.txt:${line} ${photo ? "photo " : ""}${expected}: ${prompt}`, () => {
    // Both ways a request is checked: as what the user wrote, and as a prompt on its way to the engine.
    const refused = [
      refusalOf(() => checkWords({ "Face and body": prompt }, photo)),
      refusalOf(() => checkPrompt(prompt, photo)),
    ].map((error) => error !== null);
    assert.deepEqual(refused, [expected === "block", expected === "block"]);
  });
}

test("a refusal keeps its short message and can say which words were found", () => {
  const photo = refusalOf(() => checkWords({ "Custom outfit": "NUDE" }, true))!;
  assert.equal(
    photo.message,
    "Not allowed: no nudity or sexual content. Please change “Custom outfit”.",
  );
  assert.equal(photo.detail, "Blocked: 'NUDE' (nudity-words) + photo actor");
  const young = refusalOf(() => checkPrompt("a teen, no clothes, nude"))!;
  assert.match(young.message, /with a child or young age/);
  assert.equal(
    young.detail,
    "Blocked: 'no clothes' (nudity-words), 'nude' (nudity-words), 'teen' (age-words)",
  );
  assert.deepEqual(matchesIn("nudity-words", "nude lipstick and jeans"), []);
});

test("a word list reads choices, endings, allowed phrases and ages", () => {
  const list = compileList(
    "t",
    "# a comment\n\n!blue sky\nblue\nred*\n[no|without] [a|] hat\n{under18}yo\n",
  );
  assert.deepEqual(findIn(list, "A BLUE car under a blue sky"), ["BLUE"]);
  assert.deepEqual(findIn(list, "reddish, bred"), ["reddish"]);
  assert.deepEqual(findIn(list, "no hat, without-a-hat, a hat"), ["no hat", "without-a-hat"]);
  assert.deepEqual(findIn(list, "9yo 17yo 18yo 90yo"), ["9yo", "17yo"]);
  assert.throws(() => compileList("t", "a [broken line"), /safety\/t\.txt: Cannot read/);
  // A list without a word to refuse is broken: it neither refuses everything nor counts as a check.
  assert.equal(compileList("t", "# nothing\n!blue sky\n").blocked, null);
});
