import Link from "next/link";
export default function ContentTypeNav({
  instatoon = false,
}: {
  instatoon?: boolean;
}) {
  return (
    <nav className="content-type-nav" aria-label="콘텐츠 유형과 채널">
      <Link
        href="/studio/operations"
        aria-current={!instatoon ? "page" : undefined}
      >
        상품·정보 콘텐츠
      </Link>
      <Link
        href="/studio/instatoon"
        aria-current={instatoon ? "page" : undefined}
      >
        캐릭터 인스타툰 · 다 잘하고 싶은데요
      </Link>
    </nav>
  );
}
