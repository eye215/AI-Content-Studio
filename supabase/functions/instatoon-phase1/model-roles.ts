export const modelRoles = [
  {
    key: "lightning",
    model: "nvidia/nemotron-3.5-lightning-30b-a3b",
    label: "Nemotron 3.5 Lightning 30B",
    priority: "P0",
    tasks: [
      "episode_plan",
      "script",
      "storyboard",
      "image_prompt",
      "series_strategy",
    ],
  },
  {
    key: "cosmos",
    model: "nvidia/cosmos3-nano",
    label: "Cosmos3 Nano",
    priority: "P0",
    tasks: ["character_image", "scene_image", "scene_video"],
  },
  {
    key: "super_vl",
    model: "nvidia/nemotron-3.5-super-vl-120b-a12b",
    label: "Nemotron 3.5 Super VL 120B",
    priority: "P0",
    tasks: ["character_qc"],
  },
  {
    key: "glm",
    model: "z-ai/glm-5.3-flash",
    label: "GLM 5.3 Flash",
    priority: "P1",
    tasks: ["script_backup", "direction_backup"],
  },
  {
    key: "omni",
    model: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
    label: "Nemotron 3 Nano Omni",
    priority: "P1",
    tasks: ["video_qc"],
  },
  {
    key: "bolt",
    model: "nvidia/nemotron-3.5-bolt-e4b",
    label: "Nemotron 3.5 Bolt E4B",
    priority: "P2",
    tasks: ["title", "hashtags", "post", "comment_classification"],
  },
  {
    key: "parse",
    model: "nvidia/nemotron-3.5-parse",
    label: "Nemotron 3.5 Parse",
    priority: "P2",
    tasks: ["ocr"],
  },
  {
    key: "safety",
    model: "nvidia/nemotron-3.5-content-safety",
    label: "Nemotron 3.5 Content Safety",
    priority: "P2",
    tasks: ["safety"],
  },
] as const;
export type ModelTask = (typeof modelRoles)[number]["tasks"][number];
export function modelForTask(task: ModelTask, alternative?: "glm") {
  if (alternative !== undefined) {
    if (
      alternative !== "glm" ||
      !["script", "storyboard", "episode_plan"].includes(task)
    )
      throw Error("INVALID_MODEL_ALTERNATIVE");
    return modelRoles[3];
  }
  const role = modelRoles.find((m) =>
    (m.tasks as readonly string[]).includes(task),
  );
  if (!role) throw Error("UNKNOWN_MODEL_TASK");
  return role;
}
export const taskLabels: Record<ModelTask, string> = {
  episode_plan: "에피소드 기획",
  script: "대본",
  storyboard: "콘티",
  image_prompt: "작화 프롬프트",
  series_strategy: "연재 전략",
  character_image: "캐릭터 이미지",
  scene_image: "컷 이미지",
  scene_video: "컷 영상",
  character_qc: "캐릭터·화풍·표정·머리 검수",
  script_backup: "대본 보완·대체",
  direction_backup: "연출 보완",
  video_qc: "완성 영상·음성·장면 전환 분석",
  title: "제목",
  hashtags: "해시태그",
  post: "게시글",
  comment_classification: "댓글 분류",
  ocr: "이미지 글자·손글씨·문서·표 추출",
  safety: "유해 콘텐츠·표현 검수",
};
