import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const ACTIVE_RUNTIME = "@cf/mistral/mistral-7b-instruct-v0.2-lora";

async function readConfig(env = {}) {
  const response = await worker.fetch(
    new Request("https://academy.test/api/config"),
    { AI: { run: async () => ({ response: "unused" }) }, ...env },
    {}
  );
  assert.equal(response.status, 200);
  return response.json();
}

test("the uploaded Mistral adapter becomes the student model only when its ID exists", async () => {
  const config = await readConfig({ STUDENT_LORA_ID: "test-finetune-id" });
  assert.equal(config.models.student, ACTIVE_RUNTIME);
  assert.equal(config.trainedStudentActive, true);
  assert.equal(config.trainingBaseModel, "mistralai/Mistral-7B-Instruct-v0.2");
  assert.equal(config.trainingRuntimeModel, ACTIVE_RUNTIME);
  assert.equal(config.models.teacherA, "@cf/zai-org/glm-4.7-flash");
  assert.equal(config.models.teacherB, "@cf/qwen/qwen3.8-27b");
});

test("without an uploaded adapter the configured student fallback remains unchanged", async () => {
  const config = await readConfig();
  assert.equal(config.models.student, "@cf/google/gemma-4-26b-a4b-it");
  assert.equal(config.trainedStudentActive, false);
});
