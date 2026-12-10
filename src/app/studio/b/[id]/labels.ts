const states: Record<string, string> = {
  draft: "주제만 있음",
  scripting: "제작 중",
  rendering: "영상 합성 중",
  review_pending: "검수 대기",
  approved: "승인됨",
  blocked: "오류",
  published: "게시됨",
};
export const stateLabel = (state: string) => states[state] ?? state;

const errors: Record<string, string> = {
  SCRIPT_INVALID:
    "대본 형식이 올바르지 않았습니다. 다시 생성해 주세요(두 모델 모두 실패).",
  SCRIPT_MODEL_FAILED: "대본 모델(NVIDIA) 호출이 실패했습니다.",
  SCRIPT_REQUIRED: "먼저 대본을 만들어 주세요.",
  IMAGE_DAILY_LIMIT:
    "무료 이미지 한도(최근 24시간 기준)에 도달했습니다. 몇 시간 뒤 다시 시도하거나 ‘내 이미지 올리기’를 쓰세요.",
  IMAGE_MODEL_FAILED: "이미지 생성(Workers AI)이 실패했습니다.",
  IMAGE_RUNTIME_UNAVAILABLE: "이미지 생성 기능이 서버에 연결되지 않았습니다.",
  VOICE_DAILY_LIMIT:
    "무료 음성 생성 한도에 도달했습니다. 잠시 후(또는 내일) 다시 시도하세요.",
  VOICE_MODEL_FAILED: "음성 생성(Gemini)이 실패했습니다.",
  VOICE_REQUIRED: "먼저 음성을 만들어 주세요.",
  SCENE_IMAGES_REQUIRED: "모든 장면 이미지를 먼저 만들어 주세요.",
  RENDER_EXISTS_OR_IN_PROGRESS: "이미 영상 합성이 대기 중이거나 진행 중입니다.",
  RENDER_REQUIRED: "완성된 영상이 있어야 승인할 수 있습니다.",
  MEDIA_STORAGE_UNAVAILABLE: "저장소(R2)가 서버에 연결되지 않았습니다.",
  AI_GATEWAY_NOT_CONFIGURED: "AI 연결 설정이 서버에 없습니다.",
  INSTAGRAM_URL_INVALID:
    "인스타 게시물 링크가 아닙니다. 게시물의 ··· → 링크 복사로 받은 주소를 넣어 주세요.",
  NO_FINISHED_VIDEO: "이 편은 아직 완성된 영상이 없습니다.",
  INSTAGRAM_NOT_CONFIGURED:
    "인스타그램 토큰이 아직 등록되지 않았습니다. 안내대로 Cloudflare에 IG_ACCESS_TOKEN을 추가해 주세요.",
  INSTAGRAM_TOKEN_INVALID:
    "인스타그램 토큰이 만료되었거나 잘못되었습니다. Meta 개발자 페이지에서 새 토큰을 만들어 다시 등록해 주세요.",
  INSTAGRAM_API_FAILED:
    "인스타그램에서 정보를 가져오지 못했습니다. 잠시 후 다시 시도해 주세요.",
  MUSIC_REQUIRED:
    "이 브랜드에 배경음악이 없습니다. 배경음악을 먼저 등록해 주세요.",
  REVISE_NOT_APPLIED:
    "AI가 수정 요청을 반영하지 못했습니다. 한 번 더 누르거나, 바뀌어야 할 내용을 더 구체적으로 적어 주세요.",
  ANALYSIS_FAILED:
    "소재 분석 모델(NVIDIA) 응답이 올바르지 않았습니다. 다시 눌러 주세요.",
  CANDIDATE_BLOCKED: "권리 확인 전이라 아직 만들 수 없는 소재입니다.",
  REFERENCE_TYPE_INVALID: "JPG, PNG, WEBP 이미지만 올릴 수 있습니다.",
  REFERENCE_TOO_LARGE: "10MB 이하 이미지만 올릴 수 있습니다.",
  IMAGE_PROMPT_REVISE_FAILED:
    "수정 요청을 이미지 프롬프트로 바꾸지 못했습니다. 다시 시도해 주세요.",
  UPLOAD_TOO_LARGE: "15MB 이하 이미지만 올릴 수 있습니다.",
  UNAUTHENTICATED: "로그인이 만료되었습니다. 다시 로그인해 주세요.",
};
export const errorLabel = (code: string) =>
  errors[code] ?? `처리하지 못했습니다 (${code}).`;
