import Link from "next/link";
import { redirect } from "next/navigation";
import { authenticated } from "../../../server/auth/request";
import { type Channel, listChannels } from "../../../server/channels";
import { StudioError } from "../../../server/errors";
import Operations from "./operations";
export const dynamic = "force-dynamic";
export default async function Page() {
  let channels: Channel[] = [];
  let canWrite = false;
  try {
    const data = await authenticated(async (tx, id) => ({
      channels: await listChannels(tx),
      canWrite: id.role !== "viewer",
    }));
    channels = data.channels;
    canWrite = data.canWrite;
  } catch (e) {
    if (
      e instanceof StudioError &&
      [
        "UNAUTHENTICATED",
        "AUTH_NOT_CONFIGURED",
        "WORKSPACE_ACCESS_DENIED",
      ].includes(e.code)
    )
      redirect("/login");
    throw e;
  }
  return (
    <main className="studio-main">
      <Link href="/studio">← 관리자</Link>
      <h1>채널 운영</h1>
      <p>
        콘셉트별 소재를 비교하고 게시할 계정을 연결하세요. 계정 연결 전에도 영상
        제작과 검수는 가능합니다.
      </p>
      <Operations initialChannels={channels} canWrite={canWrite} />
    </main>
  );
}
