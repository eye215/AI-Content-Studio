import Link from "next/link";
import { redirect } from "next/navigation";
import { authenticated } from "../../../server/auth/request";
import { StudioError } from "../../../server/errors";

export const dynamic = "force-dynamic";
export const metadata = { title: "인스타툰 소재", robots: { index: false, follow: false } };

type Story = { story_no: number; category: string; title: string; details: string };
type Candidate = { candidate_no: number; category: string; title: string; concept: string; story_no: number | null };

async function readArchive<T>(table: "story_archive" | "episode_candidates", query: string): Promise<T[]> {
  const origin = process.env.COMIC_SUPABASE_URL;
  const key = process.env.COMIC_SUPABASE_SERVICE_KEY;
  if (!origin || !key) throw new Error("not configured");
  const url = new URL(origin);
  if (url.protocol !== "https:" || !/^[a-z0-9]+\.supabase\.co$/.test(url.hostname) || url.port || url.username || url.password) throw new Error("invalid origin");
  const response = await fetch(new URL("/rest/v1/" + table + "?" + query, url.origin), {
    headers: { apikey: key, Authorization: "Bearer " + key },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error("archive unavailable");
  const data: unknown = await response.json();
  if (!Array.isArray(data)) throw new Error("invalid archive response");
  return data as T[];
}

export default async function ComicArchivePage() {
  let allowed = false;
  try {
    allowed = await authenticated(async (_tx, identity) =>
      identity.role === "admin" &&
      Boolean(process.env.COMIC_WORKSPACE_ID) &&
      identity.workspaceId === process.env.COMIC_WORKSPACE_ID,
    );
  } catch (error) {
    if (error instanceof StudioError && ["UNAUTHENTICATED", "AUTH_NOT_CONFIGURED", "WORKSPACE_ACCESS_DENIED"].includes(error.code)) redirect("/login");
    throw error;
  }
  if (!allowed) return <main className="studio-main"><Link href="/studio">← 관리자</Link><p>소재 열람 권한 또는 작업 공간 설정이 필요합니다.</p></main>;
  let stories: Story[] = [];
  let candidates: Candidate[] = [];
  let failed = false;
  try {
    [stories, candidates] = await Promise.all([
      readArchive<Story>("story_archive", "select=story_no,category,title,details&order=story_no.asc&limit=500"),
      readArchive<Candidate>("episode_candidates", "select=candidate_no,category,title,concept,story_no&order=candidate_no.asc&limit=500"),
    ]);
  } catch {
    failed = true;
  }
  return (
    <main className="studio-main">
      <Link href="/studio">← 관리자</Link>
      <h1>인스타툰 소재 아카이브</h1>
      <p>20화까지 직접 게시 · 자동 게시 없음 · 원본 열람 전용</p>
      {failed ? <p>Supabase 연결을 확인해 주세요. 서버 설정 또는 접근 권한 오류입니다.</p> : (
        <>
          <h2>상세 이야기 {stories.length}개</h2>
          {stories.map((story) => <details key={story.story_no}><summary>{story.story_no}. [{story.category}] {story.title}</summary><p>{story.details}</p></details>)}
          <h2>회차 후보 {candidates.length}개</h2>
          {candidates.map((candidate) => <details key={candidate.candidate_no}><summary>{candidate.candidate_no}. [{candidate.category}] {candidate.title}</summary><p>{candidate.concept}</p><p>연결 이야기: {candidate.story_no ?? "확인 필요"}</p></details>)}
        </>
      )}
    </main>
  );
}
