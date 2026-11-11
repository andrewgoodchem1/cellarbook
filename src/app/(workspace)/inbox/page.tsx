import { Suspense } from "react";
import DocumentInboxView from "@/components/cellar-book/DocumentInboxView";

export default function InboxPage() {
  return <Suspense fallback={<div className="min-h-80 animate-pulse rounded-md border border-border bg-card" aria-label="Loading documents" />}><DocumentInboxView /></Suspense>;
}
