import type { Metadata } from "next";
import DocumentReviewView from "@/components/cellar-book/DocumentReviewView";

export const metadata: Metadata = {
  title: "Review document | CellarBook",
  description: "Check supplier paperwork before saving it or posting stock movements.",
};

export default function DocumentReviewPage() {
  return <DocumentReviewView />;
}
