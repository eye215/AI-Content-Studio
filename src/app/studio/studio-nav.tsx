"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  ["/studio", "통합 현황", "overview"],
  ["/studio/brands", "브랜드 관리", "brands"],
  ["/studio/production", "콘텐츠 제작", "production"],
  ["/studio/publishing", "게시 관리", "publishing"],
  ["/studio/analytics", "성과·수익", "analytics"],
  ["/studio/system", "시스템 상태", "system"],
] as const;
export default function StudioNav() {
  const path = usePathname();
  return (
    <aside className="studio-sidebar">
      <Link href="/studio" className="studio-logo">
        <span aria-hidden="true">cs</span>
        <strong>Content Studio</strong>
      </Link>
      <nav aria-label="스튜디오 메뉴">
        {links.map(([href, label, key]) => {
          const active =
            path === href ||
            (key === "production" &&
              ["/studio/instatoon", "/studio/reels", "/studio/operations"].some(
                (p) => path.startsWith(p),
              ));
          return (
            <Link
              href={href}
              key={href}
              aria-current={active ? "page" : undefined}
            >
              <span className="nav-symbol" aria-hidden="true">
                {
                  {
                    overview: "◫",
                    brands: "▦",
                    production: "▷",
                    publishing: "▤",
                    analytics: "↗",
                    system: "⚙",
                  }[key]
                }
              </span>
              {label}
            </Link>
          );
        })}
      </nav>
      <div className="studio-sidebar-foot">
        <span className="status-dot" />
        직접 검수 후 게시<p>여러 브랜드, 하나의 스튜디오</p>
      </div>
    </aside>
  );
}
