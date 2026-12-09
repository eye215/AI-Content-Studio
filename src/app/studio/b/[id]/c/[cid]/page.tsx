import { redirect } from "next/navigation";
import { authenticated } from "../../../../../../server/auth/request";
import { StudioError } from "../../../../../../server/errors";
import {
  brandPolicy,
  loadContent,
  uuidParam,
} from "../../../../../../server/production/studio";
import ContentWorkspace from "./content-workspace";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ id: string; cid: string }> };
export default async function Page({ params }: Props) {
  const p = await params;
  const channelId = uuidParam(p.id);
  const contentId = uuidParam(p.cid);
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
