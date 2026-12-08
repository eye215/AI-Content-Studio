import { expect, it } from "vitest";
import {
  modelForTask,
  modelRoles,
} from "../supabase/functions/instatoon-phase1/model-roles";

it("routes each requested job to its assigned model, including explicit GLM backup", () => {
  for (const t of [
    "episode_plan",
    "script",
    "storyboard",
    "image_prompt",
    "series_strategy",
  ] as const)
    expect(modelForTask(t).model).toBe("nvidia/nemotron-3.5-lightning-30b-a3b");
  for (const t of ["character_image", "scene_image", "scene_video"] as const)
    expect(modelForTask(t).model).toBe("nvidia/cosmos3-nano");
  expect(modelForTask("character_qc").model).toBe(
    "nvidia/nemotron-3.5-super-vl-120b-a12b",
  );
  expect(modelForTask("video_qc").model).toBe(
    "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
  );
  expect(modelForTask("post").model).toBe("nvidia/nemotron-3.5-bolt-e4b");
  expect(modelForTask("ocr").model).toBe("nvidia/nemotron-3.5-parse");
  expect(modelForTask("safety").model).toBe(
    "nvidia/nemotron-3.5-content-safety",
  );
  expect(modelForTask("script", "glm").model).toBe("z-ai/glm-5.3-flash");
  expect(() => modelForTask("scene_image", "glm")).toThrow();
  expect(modelRoles).toHaveLength(8);
});
it("rejects unknown jobs and unknown alternatives instead of choosing a working model", () => {
  expect(() => modelForTask("random" as never)).toThrow();
  expect(() => modelForTask("script", "random" as never)).toThrow();
});
