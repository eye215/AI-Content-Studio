import { redirect } from "next/navigation";
import { authenticated } from "../../server/auth/request";
import { loadDashboard } from "../../server/dashboard";
import { StudioError } from "../../server/errors";
import LogoutButton from "./logout-button";
import Overview from "./overview";
export default async function DashboardPage({
  mode = "overview",
}: {
  mode?: "overview" | "publishing" | "analytics";
}) {
  let workspaceName = "";
  let brands: Awaited<ReturnType<typeof loadDashboard>> = [];
  try {
    brands = await authenticated(async (tx, id) => {
      workspaceName =
        (
          await tx.query<{ name: string }>(
            "SELECT name FROM studio.workspaces WHERE id=$1",
            [id.workspaceId],
          )
        ).rows[0]?.name ?? "";
      return loadDashboard(tx, id.workspaceId);
    });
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
  const title = {
    overview: "스튜디오 한눈에 보기",
    publishing: "게시 관리",
    analytics: "성과·수익",
  }[mode];
  return (
    <main className="studio-main dashboard-main">
      <header className="studio-header">
        <div>
          <h1>{title}</h1>
          <p>{workspaceName} · 브랜드별 제작부터 성과까지</p>
        </div>
        <LogoutButton />
      </header>
      <Overview brands={brands} mode={mode} />
    </main>
  );
}
