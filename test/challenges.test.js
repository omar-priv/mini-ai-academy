import test from "node:test";
import assert from "node:assert/strict";
import { CHALLENGE_COUNT, chooseChallenge } from "../src/challenges.js";

test("challenge library contains a substantial set of curated questions", () => {
  assert.equal(CHALLENGE_COUNT, 64);
});

test("every topic and difficulty resolves to a question and grading rubric", () => {
  const topics = ["programming", "logic", "arabic", "general"];
  const levels = ["easy", "medium", "hard", "expert"];
  for (const topic of topics) {
    for (const difficulty of levels) {
      const question = chooseChallenge(topic, difficulty);
      assert.equal(question.topic, topic);
      assert.equal(question.difficulty, difficulty);
      assert.ok(question.prompt.length > 35);
      assert.ok(question.rubric.length > 20);
      assert.ok(question.id.startsWith(topic === "programming" ? "py-" :
        topic === "logic" ? "lo-" : topic === "arabic" ? "ar-" : "ge-"));
    }
  }
});

test("unknown categories safely fall back to general questions", () => {
  const question = chooseChallenge("unknown-category", "unknown-level");
  assert.equal(question.topic, "general");
  assert.equal(question.difficulty, "medium");
  assert.ok(question.prompt);
  assert.ok(question.rubric);
});
