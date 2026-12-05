"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Beer, Building2 } from "lucide-react";

import { createCellarGroup, getCellarSnapshot, saveCellarSnapshot, startCellarPhotoUpload } from "@/app/cellar-actions";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { readCellarOperations } from "@/lib/cellar-operations";
import type { CellarDocument, CellarState, RolePermissionOverrides, UploadReviewDraft } from "@/lib/cellar-data";
import { clearDocumentPhotos, getDocumentPhoto } from "@/lib/cellar-attachments";

const savedDataKey = "cellarbook-demo-v1";

export default function GroupSetupView({ memberName }: { memberName: string }) {
  const router = useRouter();
  const [groupName, setGroupName] = useState("");
  const [hasSavedRecords, setHasSavedRecords] = useState(false);
  const [bringSavedRecords, setBringSavedRecords] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [complete, setComplete] = useState(false);

  useEffect(() => {
    setHasSavedRecords(Boolean(window.localStorage.getItem(savedDataKey)));
  }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      let importedPayload: unknown;
      let importedData: CellarState | undefined;
      if (bringSavedRecords && hasSavedRecords) {
        const saved = window.localStorage.getItem(savedDataKey);
        if (saved) {
          const parsed = JSON.parse(saved) as Partial<{
            data: CellarState;
            reviewDrafts: UploadReviewDraft[];
            rolePermissionOverrides: RolePermissionOverrides;
          }>;
          if (parsed.data && Array.isArray(parsed.data.sites) && Array.isArray(parsed.data.products)) {
            importedData = parsed.data;
            importedPayload = {
              data: parsed.data,
              reviewDrafts: parsed.reviewDrafts ?? [],
              operations: readCellarOperations(),
              rolePermissionOverrides: parsed.rolePermissionOverrides ?? {},
            };
          }
        }
      }
      const created = await createCellarGroup(groupName, importedPayload);
      if (created.error) throw new Error(created.error);
      if (!created.groupId) throw new Error("The organisation could not be created.");
      let failedPhotoTransfers = 0;
      const legacyPhotos = importedData?.documents.filter((document) => document.sourcePhotoId && !/^https:\/\//i.test(document.sourcePhotoId)) ?? [];
      const legacyPhotoIds = legacyPhotos.map((document) => document.sourcePhotoId as string);
      const photoUrls = new Map<string, string>();
      for (const photoId of [...new Set(legacyPhotoIds)]) {
        try {
          const photo = await getDocumentPhoto(photoId);
          if (!photo || !photo.type.startsWith("image/")) {
            failedPhotoTransfers += 1;
            continue;
          }
          const contentType = photo.type || "image/jpeg";
          const sourceDocument = legacyPhotos.find((document) => document.sourcePhotoId === photoId);
          if (!sourceDocument) {
            failedPhotoTransfers += 1;
            continue;
          }
          const target = await startCellarPhotoUpload({ filename: `paperwork-${photoUrls.size + 1}`, contentType, size: photo.size, siteId: sourceDocument.siteId, documentType: sourceDocument.type }, created.groupId);
          const response = await fetch(target.uploadUrl, { method: "PUT", headers: { "Content-Type": contentType }, body: photo });
          if (!response.ok) {
            failedPhotoTransfers += 1;
            continue;
          }
          photoUrls.set(photoId, target.publicUrl);
        } catch {
          failedPhotoTransfers += 1;
        }
      }
      if (photoUrls.size) {
        const snapshot = await getCellarSnapshot(created.groupId);
        const updatePhoto = (document: CellarDocument) => ({ ...document, sourcePhotoId: document.sourcePhotoId ? photoUrls.get(document.sourcePhotoId) ?? document.sourcePhotoId : undefined });
        const result = await saveCellarSnapshot({
          data: { ...snapshot.data, documents: snapshot.data.documents.map(updatePhoto) },
          reviewDrafts: snapshot.reviewDrafts.map((draft) => ({ ...draft, document: updatePhoto(draft.document) })),
          operations: snapshot.operations,
          rolePermissionOverrides: snapshot.rolePermissionOverrides,
        }, snapshot.revision, snapshot.groupId);
        if (result.conflict) throw new Error("New changes arrived during import. Your browser records have been kept; retry the import before clearing them.");
      }
      if (!failedPhotoTransfers && importedData) {
        window.localStorage.removeItem(savedDataKey);
        window.localStorage.removeItem("cellarbook-operations-v1");
        void clearDocumentPhotos().catch(() => undefined);
      } else if (failedPhotoTransfers) {
        setError(`Your group is ready, but ${failedPhotoTransfers} older document photo${failedPhotoTransfers === 1 ? "" : "s"} couldn’t be shared. Please re-upload those photos from this device.`);
        setComplete(true);
        return;
      }
      router.replace("/");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Your pub group couldn’t be created. Try again.");
    } finally {
      setPending(false);
    }
  };

  return (
    <main className="grid min-h-dvh place-items-center bg-background px-4 py-10 text-foreground">
      <Card className="w-full max-w-lg border-border bg-card shadow-sm">
        <CardHeader className="space-y-4 px-6 pt-7 sm:px-8">
          <div className="flex size-11 items-center justify-center rounded-full bg-primary text-primary-foreground"><Beer size={20} strokeWidth={1.7} /></div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">First, set up your group</p>
            <CardTitle className="mt-2 font-heading text-3xl">Your pubs, together</CardTitle>
            <CardDescription className="mt-2 leading-6">{memberName}, name the pub group that will own the shared stock book. You’ll start as its Group Admin and can invite staff next.</CardDescription>
          </div>
        </CardHeader>
        <CardContent className="px-6 pb-7 sm:px-8">
          <form className="space-y-5" onSubmit={submit}>
            <div className="space-y-2"><Label htmlFor="group-name">Pub group name</Label><div className="relative"><Building2 size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground" /><Input id="group-name" className="pl-9" value={groupName} onChange={(event) => setGroupName(event.target.value)} placeholder="e.g. The Copper Kettle Group" required minLength={2} maxLength={80} /></div></div>
            {hasSavedRecords && <label className="flex cursor-pointer items-start gap-3 rounded-md border border-border bg-muted/25 p-3.5 text-sm"><input className="mt-1 accent-primary" type="checkbox" checked={bringSavedRecords} onChange={(event) => setBringSavedRecords(event.target.checked)} /><span><span className="font-medium">Keep the records saved on this device</span><span className="mt-1 block text-xs leading-5 text-muted-foreground">Your current sites, stock, paperwork, review drafts, wastage, cleaning and settings will be brought into the shared group.</span></span></label>}
            {error && <p role={complete ? "status" : "alert"} className={`rounded-md border px-3 py-2.5 text-sm ${complete ? "border-warning/25 bg-warning/5 text-warning" : "border-destructive/25 bg-destructive/5 text-destructive"}`}>{error}</p>}
            {complete ? <Button type="button" className="h-11 w-full gap-2" onClick={() => { router.replace("/"); router.refresh(); }}>Open CellarBook<ArrowRight size={16} /></Button> : <Button type="submit" className="h-11 w-full gap-2" disabled={pending}>{pending ? "Creating your group…" : "Create pub group"}<ArrowRight size={16} /></Button>}
          </form>
          <p className="mt-4 text-center text-xs leading-5 text-muted-foreground">Signed in as {memberName}. Your staff can join with individual accounts and invitations.</p>
        </CardContent>
      </Card>
    </main>
  );
}
