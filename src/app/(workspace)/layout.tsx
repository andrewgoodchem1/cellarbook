import CellarBookShell from "@/components/cellar-book/CellarBookShell";

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return <CellarBookShell>{children}</CellarBookShell>;
}
