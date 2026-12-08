import type { ReactNode } from "react";
import StudioNav from "./studio-nav";
export default function StudioLayout({ children }: { children: ReactNode }) {
  return (
    <div className="studio-shell">
      <a className="skip-link" href="#studio-content">
        본문으로 건너뛰기
      </a>
      <StudioNav />
      <div id="studio-content" className="studio-content">
        {children}
      </div>
    </div>
  );
}
