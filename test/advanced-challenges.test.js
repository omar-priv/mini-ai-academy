import test from "node:test";
import assert from "node:assert/strict";
import {
  ADVANCED_CHALLENGE_COUNT,
  chooseAdvancedChallenge,
  getAdvancedChallengeCounts
} from "../src/advanced-challenges.js";

test("advanced question bank is exactly 500: 250 programming and 250 psychology", () => {
  assert.equal(ADVANCED_CHALLENGE_COUNT, 500);
  assert.deepEqual(getAdvancedChallengeCounts(), {
    total: 500,
    programming: 250,
    psychology: 250
  });
});

test("questions expose a clear expert prompt and grading rubric", () => {
  for (const topic of ["programming", "psychology"]) {
    for (const difficulty of ["hard", "expert"]) {
      for (let index = 0; index < 30; index++) {
        const question = chooseAdvancedChallenge(topic, difficulty);
        assert.equal(question.topic, topic);
        assert.equal(question.difficulty, difficulty);
        assert.ok(question.prompt.length > 180);
        assert.ok(question.rubric.length > 80);
        assert.ok(question.id);
      }
    }
  }
});

test("unknown subject falls back to the complete bank safely", () => {
  const question = chooseAdvancedChallenge("unknown-topic", "expert");
  assert.ok(["programming", "psychology"].includes(question.topic));
  assert.ok(question.prompt);
});
