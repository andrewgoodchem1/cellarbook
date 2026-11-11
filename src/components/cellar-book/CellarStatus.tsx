import { Badge } from "@/components/ui/badge";
import type { DocumentStatus } from "@/lib/cellar-data";
import { statusClass } from "@/lib/cellar-utils";

interface CellarStatusProps {
  status: DocumentStatus;
}

export default function CellarStatus({ status }: CellarStatusProps) {
  return <Badge variant="outline" className={`whitespace-nowrap font-medium ${statusClass(status)}`}>{status}</Badge>;
}
