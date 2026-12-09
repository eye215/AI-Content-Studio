"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export type BrandChip = { id: string; name: string; color: string };
/** Always-visible brand context: each brand has its own workspace. */
export default function BrandSwitcher({ brands }: { brands: BrandChip[] }) {
  const path = usePathname();
  if (!brands.length) return null;
  return (
    <nav className="brand-switcher" aria-label="브랜드 선택">
      {brands.map((b) => {
        const href = `/studio/b/${b.id}`;
        const active = path === href || path.startsWith(`${href}/`);
        return (
          <Link
            key={b.id}
            href={href}
            aria-current={active ? "page" : undefined}
            style={{ ["--brand" as string]: b.color }}
          >
            <span className="brand-dot" aria-hidden="true" />
            {b.name}
          </Link>
        );
      })}
    </nav>
  );
}
