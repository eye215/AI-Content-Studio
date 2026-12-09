import { notFound, redirect } from "next/navigation";
import { authenticated } from "../../../../../../server/auth/request";
import { StudioError } from "../../../../../../server/errors";
import { isUuid } from "../../../../../../server/production/ids";
import {
  brandPolicy,
  loadContent,
} from "../../../../../../server/production/studio";
import ContentWorkspace from "./content-workspace";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ id: string; cid: string }> };
export default async function Page({ params }: Props) {
  const p = await params;
  const channelId = p.id;
  const contentId = p.cid;
  if (!isUuid(channelId) || !isUuid(contentId)) notFound();
  try {
    const data = await authenticated(async (tx) => {
      const detail = await loadContent(tx, contentId);
      if (detail.content.channelId !== channelId)
        throw new StudioError("NOT_FOUND");
      return { detail, brand: await brandPolicy(tx, channelId) };
    });
    return (
      <ContentWorkspace
        initial={data.detail}
        brand={{
          id: channelId,
          name: data.brand.name,
          template: String(data.brand.brand.template ?? ""),
        }}
      />
    );
  } catch (e) {
    if (e instanceof StudioError && e.code === "NOT_FOUND") notFound();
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
}
