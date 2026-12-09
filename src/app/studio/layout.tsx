import type { ReactNode } from "react";
import { authenticated } from "../../server/auth/request";
import BrandSwitcher, { type BrandChip } from "./brand-switcher";
import StudioNav from "./studio-nav";

async function brandChips(): Promise<BrandChip[]> {
  try {
    return await authenticated(async (tx) => {
      const r = await tx.query<{
        id: string;
        name: string;
        color: string | null;
      }>(
        `SELECT c.id, c.name, p.brand_json->>'color' AS color
         FROM studio.channels c JOIN studio.channel_policies p ON p.id = c.active_policy_id
         WHERE c.status <> 'archived' ORDER BY c.created_at`,
      );
      return r.rows.map((b) => ({
        id: b.id,
        name: b.name,
        color: b.color ?? "#14766c",
      }));
    });
  } catch {
    return []; // Pages handle the login redirect themselves.
  }
}
export default async function StudioLayout({
  children,
}: {
  children: ReactNode;
}) {
  const brands = await brandChips();
  return (
    <div className="studio-shell">
      <a className="skip-link" href="#studio-content">
        본문으로 건너뛰기
      </a>
      <StudioNav />
      <div id="studio-content" className="studio-content">
        <BrandSwitcher brands={brands} />
        {children}
      </div>
    </div>
  );
}
