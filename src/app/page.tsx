import DashboardView from "@/components/cellar-book/DashboardView";
import CellarBookShell from "@/components/cellar-book/CellarBookShell";

export default function Home() {
  return (
    <CellarBookShell>
      <DashboardView />
    </CellarBookShell>
  );
}
