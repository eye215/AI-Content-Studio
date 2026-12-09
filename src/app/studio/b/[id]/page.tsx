import { notFound, redirect } from "next/navigation";
import { authenticated } from "../../../../server/auth/request";
import { StudioError } from "../../../../server/errors";
import { isUuid } from "../../../../server/production/ids";
import {
  brandPolicy,
  isToon,
  listContents,
} from "../../../../server/production/studio";
import BrandWorkspace from "./workspace";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ id: string }> };
export default async function Page({ params }: Props) {
  const id = (await params).id;
  if (!isUuid(id)) notFound();
  try {
    const data = await authenticated(async (tx) => ({
      brand: await brandPolicy(tx, id),
      contents: await listContents(tx, id),
    }));
    return (
      <BrandWorkspace
        brand={{
          id: data.brand.channelId,
          name: data.brand.name,
          concept: data.brand.concept,
          audience: data.brand.audience,
          template: String(data.brand.brand.template ?? ""),
          color: String(data.brand.brand.color ?? "#14766c"),
          toon: isToon(data.brand),
        }}
        contents={data.contents}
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
