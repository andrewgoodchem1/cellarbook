"use server";

// Retain a safe response for stale tabs that still reference the previous action.
// No document data is read, uploaded or sent to an extraction provider.
export async function scanSupplierDocument(): Promise<{ error: string }> {
  return { error: "Document scanning is unavailable for now. Enter the paperwork manually." };
}
