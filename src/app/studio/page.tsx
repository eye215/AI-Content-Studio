import DashboardPage from "./dashboard-page";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "통합 현황 · AI Content Studio",
  robots: { index: false, follow: false },
};
export default function Page() {
  return <DashboardPage />;
}
