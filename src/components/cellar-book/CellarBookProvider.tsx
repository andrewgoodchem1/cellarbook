"use client";

import { productsForPubWastage } from "@/lib/cellar-wastage-products";
import { applyRecipeWastage, validCocktailRecipe } from "@/lib/cellar-recipe-wastage";
import type { WastageRecord } from "@/lib/cellar-operations";
import { canCompleteReviewedCount } from "@/lib/cellar-count-progress";
import { setCountProductSold, setSiteProductSold } from "@/lib/cellar-count-range";
import { transferCaseSize, individualTransferQuantity } from "@/lib/cellar-transfer-units";
import { premixMlPerCocktail } from "@/lib/cellar-cocktail-portions";
import { pendingCountItems, resolveUnlistedItem } from "@/lib/cellar-unlisted-count";
import { mayDeleteStockCount } from "@/lib/cellar-draught-count";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { productsForPubDraught, validPubDraughtSetup } from "@/lib/cellar-draught-setup";
import { toast } from "sonner";
import { canManageProducts, canUseProductSupplier } from "@/lib/cellar-product-access";
import { mergeCellarChanges } from "@/lib/cellar-merge";
import { getCellarSnapshot, createCellarInvite, removeCellarMember, saveCellarSnapshot, updateCellarMember } from "@/app/cellar-actions";
import {
  can,
  cocktailPremixYieldMl,
  getDefaultDraughtLines,
  IN_HOUSE_SUPPLIER_ID,
  permissionActions,
  productUnitLabel,
  recipeIngredientCost,
  recipeIngredientStockUnits,
  type CocktailBatchRecord,
  type CocktailRecipe,
  type CocktailServeRecord,
  type CellarDocument,
  type CellarState,
  type DocumentLine,
  type DocumentStatus,
  type DocumentType,
  type Product,
  type RecipeIngredient,
  type PermissionAction,
  type Role,
  type RolePermissionOverrides,
  type Site,
  type SiteDraughtLine,
  type Supplier,
  type StockCount,
  type StockTransfer,
  type UploadReviewDraft,
  type WeeklyProductSale,
} from "@/lib/cellar-data";
import { deleteDocumentPhoto } from "@/lib/cellar-attachments";
import type { CellarSnapshot } from "@/lib/cellar-workspace";
import { EMPTY_OPERATIONS_STORE, type OperationsStore } from "@/lib/cellar-operations";

const DEFAULT_SITE = "group";

function recipeProduct(recipe: CocktailRecipe, products: Product[], canSeePrices: boolean): Product {
  const linkedProduct = products.find((product) => product.recipeId === recipe.id);
  const batchCost = canSeePrices
    ? recipe.premixIngredients.reduce((total, ingredient) => {
        const product = products.find((item) => item.id === ingredient.productId && !item.recipeId);
        return total + (product ? recipeIngredientCost(product, ingredient.quantityMl) : 0);
      }, 0)
    : linkedProduct?.cost ?? 0;
  return {
    id: linkedProduct?.id ?? `cocktail-recipe-${recipe.id}`,
    recipeId: recipe.id,
    name: recipe.name.trim(),
    category: "Cocktail mixes",
    pack: `${cocktailPremixYieldMl(recipe, products)} ml premix`,
    unit: "ml",
    containerMl: 1,
    par: 0,
    cost: Number(batchCost.toFixed(4)),
    supplierId: IN_HOUSE_SUPPLIER_ID,
    stock: {},
    opening: {},
  };
}

interface CellarBookContextValue {
  groupId: string;
  data: CellarState;
  role: Role;
  siteId: string;
  allowedSiteIds: string[];
  memberName: string;
  memberEmail: string;
  memberId: string;
  groupName: string;
  operations: OperationsStore;
  reviewDrafts: UploadReviewDraft[];
  lastSupplierId: string;
  ready: boolean;
  saveStatus: "saving" | "saved" | "error";
  retrySave: () => void;
  flushSave: () => Promise<boolean>;
  refreshWorkspace: () => Promise<void>;
  canDo: (action: Parameters<typeof can>[1]) => boolean;
  canForRole: (role: Role, action: PermissionAction) => boolean;
  rolePermissionOverrides: RolePermissionOverrides;
  setRolePermission: (role: Role, action: PermissionAction, allowed: boolean) => void;
  setSiteId: (siteId: string) => void;
  setOperations: (operations: OperationsStore | ((current: OperationsStore) => OperationsStore)) => void;
  setLastSupplierId: (supplierId: string) => void;
  setReviewDrafts: (drafts: UploadReviewDraft[]) => void;
  updateReviewDraft: (draft: UploadReviewDraft) => void;
  saveReviewDraft: (draft: UploadReviewDraft, approve: boolean) => string | null;
  approveDocument: (id: string) => void;
  setDocumentStatus: (id: string, status: DocumentStatus) => void;
  updateDocument: (document: CellarDocument) => void;
  addDocument: (input: { type: DocumentType; supplierId: string; siteId: string; number: string; lines: DocumentLine[]; date: string }) => string;
  addComment: (id: string, comment: string) => void;
  deleteDocument: (id: string) => void;
  addCount: (count: StockCount) => void;
  updateCount: (count: StockCount) => void;
  completeCount: (count: StockCount) => boolean;
  setStockCountProductSold: (countId: string, productId: string, sold: boolean) => boolean;
  deleteCount: (id: string) => boolean;
  addStockTransfer: (input: Omit<StockTransfer, "id" | "unit" | "transferredBy">) => StockTransfer | null;
  addSupplier: (supplier: Supplier) => boolean;
  updateSupplier: (supplier: Supplier) => boolean;
  resolveCountItem: (countId: string, itemId: string, product: Product) => boolean;
  addProduct: (product: Product) => boolean;
  updateProduct: (product: Product) => boolean;
  updateSitePar: (productId: string, targetSiteId: string, par: number | null) => boolean;
  recordWastage: (records: WastageRecord[]) => string | null;
  saveCocktailRecipe: (recipe: CocktailRecipe) => boolean;
  deleteCocktailRecipe: (recipeId: string) => boolean;
  recordCocktailBatch: (recipeId: string, siteId: string) => boolean;
  recordCocktailServings: (recipeId: string, siteId: string, servings: number) => boolean;
  setProductArchived: (productId: string, archived: boolean) => boolean;
  setSupplierArchived: (supplierId: string, archived: boolean) => boolean;
  addSite: (site: Site, supplierIds: string[]) => boolean;
  updateSiteManager: (siteId: string, managerUserId: string | null) => boolean;
  updateSiteDraughtLines: (siteId: string, lines: SiteDraughtLine[]) => boolean;
  deleteSite: (siteId: string) => boolean;
  inviteUser: (user: { name: string; email: string; role: Role; sites: string[] }) => Promise<{ inviteUrl: string; emailSent: boolean }>;
  refreshTeam: (roster: CellarState["users"]) => void;
  updateUserRole: (id: string, role: Role, sites?: string[]) => Promise<void>;
  removeUser: (id: string) => Promise<boolean>;
  setThreshold: (threshold: number) => void;
  replaceWeeklySales: (records: WeeklyProductSale[]) => void;
}

const CellarBookContext = createContext<CellarBookContextValue | null>(null);

export function CellarBookProvider({ children, snapshot }: { children: React.ReactNode; snapshot: CellarSnapshot }) {
  const [data, setData] = useState<CellarState>(snapshot.data);
  const [siteId, setSiteState] = useState(snapshot.role === "Group Admin" ? DEFAULT_SITE : snapshot.allowedSiteIds[0] ?? DEFAULT_SITE);
  const [operations, setOperations] = useState<OperationsStore>(snapshot.operations ?? EMPTY_OPERATIONS_STORE);
  const [reviewDrafts, setReviewDraftsState] = useState<UploadReviewDraft[]>(snapshot.reviewDrafts);
  const [lastSupplierId, setLastSupplierState] = useState(snapshot.data.suppliers[0]?.id ?? "");
  const [rolePermissionOverrides, setRolePermissionOverrides] = useState<RolePermissionOverrides>(snapshot.rolePermissionOverrides);
  const role = snapshot.role;
  const allowedSiteIds = snapshot.allowedSiteIds;
  const memberName = snapshot.memberName;
  const memberEmail = snapshot.memberEmail;
  const memberId = snapshot.memberId;
  const groupName = snapshot.groupName;
  const ready = true;
  const revision = useRef(snapshot.revision);
  const groupId = snapshot.groupId;
  // Membership/roster changes are saved by their own actions, not the workspace.
  const payloadJson = useMemo(() => JSON.stringify({
    data: { ...data, users: [] }, reviewDrafts, operations, rolePermissionOverrides,
  }), [data, reviewDrafts, operations, rolePermissionOverrides]);
  const [savedPayload, setSavedPayload] = useState(payloadJson);
  const [failedPayload, setFailedPayload] = useState<string | null>(null);
  const [retryAttempt, setRetryAttempt] = useState(0);
  const lastQueued = useRef<string | null>(payloadJson);
  const persistedBase = useRef(payloadJson);
  const latestPayload = useRef(payloadJson);
  latestPayload.current = payloadJson;
  const applyingRemote = useRef<string | null>(null);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const saveNow = useRef<() => void>(() => {});
  const saveStatus = savedPayload === payloadJson ? "saved" : failedPayload === payloadJson ? "error" : "saving";
  const retrySave = useCallback(() => {
    setFailedPayload(null);
    setRetryAttempt((attempt) => attempt + 1);
  }, []);

  const flushSave = useCallback(async () => {
    saveNow.current();
    await saveQueue.current;
    return latestPayload.current === persistedBase.current;
  }, []);

  useEffect(() => {
    const queueSave = () => {
      lastQueued.current = payloadJson;
      saveQueue.current = saveQueue.current.then(async () => {
        try {
          if (latestPayload.current === persistedBase.current) return;
          const requested = latestPayload.current;
          let target = JSON.parse(requested);
          let base = JSON.parse(persistedBase.current);
          let completed = false;
          for (let attempt = 0; attempt < 3; attempt += 1) {
            const result = await saveCellarSnapshot(target, revision.current, groupId);
            if ("conflict" in result && result.conflict) {
              const remote = { data: { ...result.conflict.data, users: [] }, reviewDrafts: result.conflict.reviewDrafts, operations: result.conflict.operations, rolePermissionOverrides: result.conflict.rolePermissionOverrides };
              const reconciled = mergeCellarChanges(base, target, remote);
              if (reconciled.conflicts.length) throw new Error(`Another session changed the same fields: ${reconciled.conflicts.slice(0, 3).join(", ")}. Your edits are still on screen; do not refresh until you have copied them.`);
              revision.current = result.conflict.revision;
              base = remote;
              target = reconciled.value;
              continue;
            }
            if (typeof result.revision !== "number") throw new Error("The save could not be confirmed.");
            revision.current = result.revision;
            persistedBase.current = JSON.stringify(target);
            const pending = mergeCellarChanges(JSON.parse(requested), JSON.parse(latestPayload.current), target);
            if (pending.conflicts.length) throw new Error("The saved records changed while you were editing. Your newer edits remain visible; copy them before refreshing.");
            const nextJson = JSON.stringify(pending.value);
            setSavedPayload(JSON.stringify(target));
            setFailedPayload(null);
            if (latestPayload.current !== nextJson) {
              if (nextJson === JSON.stringify(target)) applyingRemote.current = nextJson;
              setData((current) => ({ ...pending.value.data, users: current.users }));
              setReviewDraftsState(pending.value.reviewDrafts);
              setOperations(pending.value.operations);
              setRolePermissionOverrides(pending.value.rolePermissionOverrides);
            }
            completed = true;
            break;
          }
          if (!completed) throw new Error("The workspace is changing too quickly. Your edits are kept; retry in a moment.");
        } catch (error) {
          lastQueued.current = null;
          setFailedPayload(latestPayload.current);
          const message = error instanceof Error ? error.message : "Your changes couldn’t be saved.";
          toast.error("CellarBook couldn’t save that change", { description: message });
          // Keep unsaved edits visible; never reload and discard them automatically.
        }
      });
    };
    saveNow.current = queueSave;
    const leavingTab = () => { if (document.visibilityState === "hidden") queueSave(); };
    const backToTab = () => { if (latestPayload.current !== persistedBase.current) queueSave(); };
    document.addEventListener("visibilitychange", leavingTab);
    window.addEventListener("pagehide", queueSave);
    window.addEventListener("focus", backToTab);
    let timer: number | undefined;
    if (applyingRemote.current === payloadJson) {
      applyingRemote.current = null;
      lastQueued.current = payloadJson;
    } else if (lastQueued.current !== payloadJson) timer = window.setTimeout(queueSave, 500);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", leavingTab);
      window.removeEventListener("pagehide", queueSave);
      window.removeEventListener("focus", backToTab);
    };
  }, [payloadJson, retryAttempt, groupId]);

  useEffect(() => {
    if (saveStatus === "saved") return;
    const warnBeforeLeaving = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnBeforeLeaving);
    return () => window.removeEventListener("beforeunload", warnBeforeLeaving);
  }, [saveStatus]);

  const refreshWorkspace = useCallback(async () => {
    const refresh = saveQueue.current.then(async () => {
      const remote = await getCellarSnapshot(groupId);
      if (!remote) throw new Error("Access changed. Copy any edits before reloading.");
      const remotePayload = { data: { ...remote.data, users: [] }, reviewDrafts: remote.reviewDrafts, operations: remote.operations, rolePermissionOverrides: remote.rolePermissionOverrides };
      const merged = mergeCellarChanges(JSON.parse(persistedBase.current), JSON.parse(latestPayload.current), remotePayload);
      if (merged.conflicts.length) throw new Error("New shared records overlap your local edits. Your edits have been kept. Copy them before reloading; do not submit a stock movement again.");
      const remoteJson = JSON.stringify(remotePayload);
      const nextJson = JSON.stringify(merged.value);
      revision.current = remote.revision;
      persistedBase.current = remoteJson;
      lastQueued.current = remoteJson;
      latestPayload.current = nextJson;
      if (nextJson === remoteJson) applyingRemote.current = nextJson;
      setSavedPayload(remoteJson); setFailedPayload(null);
      setData({ ...merged.value.data, users: remote.data.users });
      setReviewDraftsState(merged.value.reviewDrafts);
      setOperations(merged.value.operations);
      setRolePermissionOverrides(merged.value.rolePermissionOverrides);
    });
    saveQueue.current = refresh.catch(() => {});
    await refresh;
  }, [groupId]);
  const setSiteId = (nextSiteId: string) => {
    if (nextSiteId === DEFAULT_SITE && role === "Group Admin") setSiteState(nextSiteId);
    else if (allowedSiteIds.includes(nextSiteId)) setSiteState(nextSiteId);
  };
  const setRolePermission = (targetRole: Role, action: PermissionAction, allowed: boolean) => {
    if (role !== "Group Admin" || targetRole === "Group Admin" || action === "manage-users" || !permissionActions.includes(action)) return;
    setRolePermissionOverrides((current) => ({
      ...current,
      [targetRole]: { ...current[targetRole], [action]: allowed },
    }));
  };
  const setLastSupplierId = (supplierId: string) => setLastSupplierState(supplierId);
  const setReviewDrafts = (drafts: UploadReviewDraft[]) => setReviewDraftsState(drafts);
  const updateReviewDraft = (draft: UploadReviewDraft) => setReviewDraftsState((current) => current.map((item) => item.id === draft.id ? { ...draft, reviewStatus: item.reviewStatus === "Posted" ? "Posted" : "Unsaved" } : item));

  const approveDocument = (id: string) => {
    if (!can(role, "approve", rolePermissionOverrides)) return;
    setData((current) => {
      const target = current.documents.find((document) => document.id === id);
      if (!target || target.status === "Approved") return current;
      const actor = memberName;
      const documents = current.documents.map((document) => document.id === id ? {
        ...document,
        status: "Approved" as const,
        auditTrail: [...(document.auditTrail ?? []), { action: "Approved and posted to stock", actor, timestamp: new Date().toISOString() }],
      } : document);
      const products = current.products.map((product) => {
        if (target.type === "Invoice" || product.stock[target.siteId] === undefined) return product;
        const matchedLines = target.lines.filter((line) => line.productId === product.id);
        if (!matchedLines.length) return product;
        const movement = matchedLines.reduce((sum, line) => {
          if (line.credit || target.type === "Credit note") return sum - Math.abs(line.quantity);
          return sum + Math.abs(line.quantity);
        }, 0);
        if (movement === 0) return product;
        return { ...product, stock: { ...product.stock, [target.siteId]: Math.max(0, product.stock[target.siteId] + movement) } };
      });
      return { ...current, documents, products };
    });
  };

  const saveReviewDraft = (draft: UploadReviewDraft, approve: boolean) => {
    if (approve && !can(role, "approve", rolePermissionOverrides)) return null;
    if (approve && draft.document.lines.some((line) => !line.productId)) return null;
    const mayUploadDocument = draft.document.type === "Delivery note"
      ? can(role, "upload-any", rolePermissionOverrides) || can(role, "upload-delivery", rolePermissionOverrides)
      : can(role, "upload-any", rolePermissionOverrides);
    if (!mayUploadDocument) return null;
    if (!allowedSiteIds.includes(draft.document.siteId)) return null;
    const timestamp = new Date().toISOString();
    const actor = memberName;
    const existing = data.documents.find((item) => item.id === draft.document.id);
    const alreadyPosted = existing?.status === "Approved";
    const document: CellarDocument = {
      ...draft.document,
      uploadedBy: actor,
      status: approve ? "Approved" : "Uploaded",
      auditTrail: [...(existing?.auditTrail ?? draft.document.auditTrail ?? []), ...(approve && alreadyPosted ? [] : [{
        action: approve ? "Approved and posted to stock" : "Saved as draft",
        actor,
        timestamp,
      }])],
    };
    setData((current) => {
      const currentDocument = current.documents.find((item) => item.id === document.id);
      const documents = currentDocument
        ? current.documents.map((item) => item.id === document.id ? document : item)
        : [document, ...current.documents];
      const products = !approve || alreadyPosted || document.type === "Invoice" ? current.products : current.products.map((product) => {
        if (product.stock[document.siteId] === undefined) return product;
        const movement = document.lines.filter((line) => line.productId === product.id).reduce((sum, line) => {
          return sum + (line.credit || document.type === "Credit note" ? -Math.abs(line.quantity) : Math.abs(line.quantity));
        }, 0);
        if (!movement) return product;
        return { ...product, stock: { ...product.stock, [document.siteId]: Math.max(0, product.stock[document.siteId] + movement) } };
      });
      return { ...current, documents, products };
    });
    setReviewDraftsState((current) => current.map((item) => item.id === draft.id ? { ...draft, document, reviewStatus: approve ? "Posted" : "Saved as draft" } : item));
    return document.id;
  };

  const setDocumentStatus = (id: string, status: DocumentStatus) => {
    setData((current) => ({ ...current, documents: current.documents.map((document) => document.id === id ? { ...document, status } : document) }));
  };

  const updateDocument = (updated: CellarDocument) => {
    setData((current) => ({ ...current, documents: current.documents.map((document) => document.id === updated.id ? updated : document) }));
  };

  const addDocument = (input: { type: DocumentType; supplierId: string; siteId: string; number: string; lines: DocumentLine[]; date: string }) => {
    const id = `doc-${Date.now()}`;
    const subtotal = Number(input.lines.reduce((sum, line) => sum + (input.type !== "Credit note" && line.credit ? -line.lineTotal : line.lineTotal), 0).toFixed(2));
    const document: CellarDocument = {
      ...input,
      id,
      deliveryDate: input.date,
      uploadedBy: memberName,
      status: "Needs review",
      subtotal,
      vat: Number((subtotal * 0.2).toFixed(2)),
      total: Number((subtotal * 1.2).toFixed(2)),
      comments: [],
    };
    setData((current) => ({ ...current, documents: [document, ...current.documents] }));
    return id;
  };

  const addComment = (id: string, comment: string) => {
    setData((current) => ({ ...current, documents: current.documents.map((document) => document.id === id ? { ...document, comments: [...document.comments, comment] } : document) }));
  };

  const deleteDocument = (id: string) => {
    const target = data.documents.find((document) => document.id === id);
    setData((current) => ({ ...current, documents: current.documents.filter((document) => document.id !== id) }));
    if (target?.sourcePhotoId) void deleteDocumentPhoto(target.sourcePhotoId).catch(() => undefined);
  };

  const addCount = (count: StockCount) => setData((current) => ({ ...current, counts: [count, ...current.counts] }));
  const updateCount = (count: StockCount) => setData((current) => ({ ...current, counts: current.counts.map((item) => item.id === count.id ? count : item) }));
  const deleteCount = (id: string) => {
    const count = data.counts.find((item) => item.id === id);
    if (!count || !mayDeleteStockCount(role, allowedSiteIds, count)) return false;
    setData((current) => ({ ...current, counts: current.counts.filter((item) => item.id !== id) }));
    return true;
  };
  const setStockCountProductSold = (countId: string, productId: string, sold: boolean) => {
    const count = data.counts.find((item) => item.id === countId);
    const site = data.sites.find((item) => item.id === count?.siteId);
    if (!count || count.status !== "In progress" || !site || !allowedSiteIds.includes(site.id) || !can(role, "stock-take", rolePermissionOverrides)
      || !data.products.some((product) => product.id === productId) || (!sold && !Object.hasOwn(count.quantities, productId))) return false;
    setData((current) => ({ ...current,
      sites: current.sites.map((item) => item.id === site.id ? setSiteProductSold(item, productId, sold) : item),
      counts: current.counts.map((item) => item.id === countId ? setCountProductSold(item, productId, sold) : item),
    }));
    return true;
  };
  const completeCount = (count: StockCount) => {
    if (!allowedSiteIds.includes(count.siteId) || !can(role, "stock-take", rolePermissionOverrides) || count.status !== "In progress" || !canCompleteReviewedCount(count)) { toast.error("Check every location and review the count before completing."); return false; }
    if (pendingCountItems(count).length) { toast.error("Set up all unlisted products before completing this count."); return false; }
    setData((current) => ({
      ...current,
      counts: current.counts.map((item) => item.id === count.id ? { ...count, status: "Complete" } : item),
      products: current.products.map((product) => count.quantities[product.id] === undefined || count.excludedProductIds?.includes(product.id) ? product : { ...product, stock: { ...product.stock, [count.siteId]: count.quantities[product.id] } }),
    }));
    return true;
  };
  const addStockTransfer = (input: Omit<StockTransfer, "id" | "unit" | "transferredBy">) => {
    const fromLocation = input.fromLocation?.trim() || "Pub stock";
    const toLocation = input.toLocation?.trim() || "Pub stock";
    const internalMove = input.fromSiteId === input.toSiteId;
    if (!internalMove) return null; // Cross-pub dispatch uses the locked server action.
    if (!can(role, "transfer-stock", rolePermissionOverrides) || (internalMove && fromLocation === toLocation) || !input.date || !Number.isFinite(input.quantity) || input.quantity <= 0) return null;
    if (!allowedSiteIds.includes(input.fromSiteId) || !allowedSiteIds.includes(input.toSiteId)) return null;
    if (!data.sites.some((site) => site.id === input.fromSiteId) || !data.sites.some((site) => site.id === input.toSiteId)) return null;
    const product = data.products.find((item) => item.id === input.productId);
    if (!product || product.archived || (product.stock[input.fromSiteId] ?? 0) + 1e-9 < input.quantity) return null;
    if (input.itemQuantity !== undefined) {
      const converted = individualTransferQuantity(product, input.itemQuantity);
      if (converted === null || Math.abs(converted - input.quantity) > 1e-10) return null;
    }
    const transfer: StockTransfer = {
      ...input,
      itemQuantity: input.itemQuantity,
      itemsPerCase: input.itemQuantity !== undefined ? transferCaseSize(product)! : undefined,
      fromLocation,
      toLocation,
      id: crypto.randomUUID(),
      unit: productUnitLabel(product),
      transferredBy: memberName,
      notes: input.notes.trim(),
    };
    setData((current) => {
      const currentProduct = current.products.find((item) => item.id === transfer.productId);
      if (!currentProduct || currentProduct.archived || (currentProduct.stock[transfer.fromSiteId] ?? 0) + 1e-9 < transfer.quantity) return current;
      return { ...current, transfers: [transfer, ...current.transfers] };
    });
    return transfer;
  };
  const addSupplier = (supplier: Supplier) => {
    if (role !== "Group Admin" || !can(role, "edit", rolePermissionOverrides) || !supplier.name.trim() || !supplier.sites.length || !supplier.categories.length) return false;
    if (data.suppliers.some((item) => item.name.trim().toLowerCase() === supplier.name.trim().toLowerCase())) return false;
    setData((current) => ({
      ...current,
      suppliers: [...current.suppliers, supplier],
      sites: current.sites.map((site) => ({ ...site, suppliers: site.suppliers + (supplier.sites.includes(site.id) ? 1 : 0) })),
    }));
    setLastSupplierState(supplier.id);
    return true;
  };
  const updateSupplier = (supplier: Supplier) => {
    if (role !== "Group Admin" || !can(role, "edit", rolePermissionOverrides) || !supplier.name.trim() || !supplier.sites.length || !supplier.categories.length) return false;
    if (!data.suppliers.some((item) => item.id === supplier.id) || data.suppliers.some((item) => item.id !== supplier.id && item.name.trim().toLowerCase() === supplier.name.trim().toLowerCase())) return false;
    const siteIds = [...new Set(supplier.sites.filter((id) => allowedSiteIds.includes(id)))];
    if (siteIds.length !== supplier.sites.length) return false;
    setData((current) => {
      const suppliers = current.suppliers.map((item) => item.id === supplier.id ? { ...supplier, name: supplier.name.trim(), sites: siteIds } : item);
      return {
        ...current,
        suppliers,
        sites: current.sites.map((site) => ({
          ...site,
          suppliers: suppliers.filter((item) => !item.archived && item.sites.includes(site.id)).length,
        })),
      };
    });
    return true;
  };
  const resolveCountItem = (countId: string, itemId: string, product: Product) => {
    const count = data.counts.find((item) => item.id === countId);
    if (role !== "Group Admin" || !count || !allowedSiteIds.includes(count.siteId)
      || data.products.some((item) => item.id === product.id)
      || !data.suppliers.some((supplier) => supplier.id === product.supplierId && !supplier.archived && supplier.sites.includes(count.siteId))
      || Object.values(product.stock).some((qty) => qty !== 0) || Object.values(product.opening).some((qty) => qty !== 0)) return false;
    const resolved = resolveUnlistedItem(count, itemId, product);
    if (!resolved) return false;
    setData((current) => ({ ...current, products: [...current.products, product], counts: current.counts.map((item) => item.id === countId ? resolved : item) }));
    return true;
  };
  const addProduct = (product: Product) => {
    if (!canManageProducts(role, rolePermissionOverrides) || !canUseProductSupplier(data.suppliers, product.supplierId, allowedSiteIds) || product.recipeId) return false;
    if (data.products.some((item) => item.id === product.id) || Object.values(product.stock).some((value) => value !== 0) || Object.values(product.opening).some((value) => value !== 0)) return false;
    setData((current) => ({ ...current, products: [...current.products, product] }));
    return true;
  };
  const updateProduct = (product: Product) => {
    if (!canManageProducts(role, rolePermissionOverrides) || !canUseProductSupplier(data.suppliers, product.supplierId, allowedSiteIds) || product.recipeId) return false;
    const previous = data.products.find((item) => item.id === product.id);
    if (!previous || previous.recipeId || !canUseProductSupplier(data.suppliers, previous.supplierId, allowedSiteIds) || Boolean(previous.archived) !== Boolean(product.archived)) return false;
    setData((current) => ({ ...current, products: current.products.map((item) => item.id === product.id ? product : item) }));
    return true;
  };
  const updateSitePar = (productId: string, targetSiteId: string, par: number | null) => {
    if (!["Group Admin", "Site Manager"].includes(role) || !allowedSiteIds.includes(targetSiteId) || (par !== null && (!Number.isFinite(par) || par < 0))) return false;
    const product = data.products.find((item) => item.id === productId && !item.archived && !item.recipeId);
    if (!product || !canUseProductSupplier(data.suppliers, product.supplierId, [targetSiteId])) return false;
    setData((current) => ({ ...current, products: current.products.map((item) => {
      if (item.id !== productId) return item;
      const parBySite = { ...item.parBySite };
      if (par === null) delete parBySite[targetSiteId]; else parBySite[targetSiteId] = par;
      return { ...item, parBySite };
    }) }));
    return true;
  };
  const recordWastage = (records: WastageRecord[]) => {
    if (!can(role, "record-wastage", rolePermissionOverrides) || !records.length || records.some((record) => !allowedSiteIds.includes(record.siteId) || !productsForPubWastage(data, record.siteId).some((product) => product.id === record.productId) || !record.date || !Number.isFinite(record.quantity) || record.quantity <= 0)) return "Choose valid wastage at an assigned pub.";
    const result = applyRecipeWastage(data, records);
    if ("error" in result) return result.error;
    setData(result.data);
    setOperations((current) => ({ ...current, wastage: [...result.records.map((record) => ({ ...record, recordedBy: memberName })), ...current.wastage] }));
    return null;
  };
  const saveCocktailRecipe = (recipe: CocktailRecipe) => {
    if (role !== "Group Admin" || !validCocktailRecipe(recipe, data.products)) return false;
    const savedRecipe = { ...recipe, name: recipe.name.trim(), premixYieldMl: cocktailPremixYieldMl(recipe, data.products) };
    setData((current) => {
      const linkedProduct = recipeProduct(savedRecipe, current.products, can(role, "view-prices", rolePermissionOverrides));
      const hasLinkedProduct = current.products.some((item) => item.recipeId === savedRecipe.id);
      return {
        ...current,
        cocktailRecipes: current.cocktailRecipes.some((item) => item.id === savedRecipe.id)
          ? current.cocktailRecipes.map((item) => item.id === savedRecipe.id ? savedRecipe : item)
          : [...current.cocktailRecipes, savedRecipe],
        products: hasLinkedProduct
          ? current.products.map((item) => item.recipeId === savedRecipe.id ? linkedProduct : item)
          : [...current.products, linkedProduct],
      };
    });
    return true;
  };
  const deleteCocktailRecipe = (recipeId: string) => {
    if (role !== "Group Admin" || !can(role, "edit", rolePermissionOverrides)) return false;
    const recipe = data.cocktailRecipes.find((item) => item.id === recipeId);
    if (!recipe) return false;
    const linkedProductIds = new Set(data.products.filter((product) => product.recipeId === recipeId).map((product) => product.id));
    setData((current) => ({
      ...current,
      cocktailRecipes: current.cocktailRecipes.filter((item) => item.id !== recipeId),
      products: current.products.map((product) => linkedProductIds.has(product.id) ? { ...product, recipeId: undefined, archived: true } : product),
      sites: current.sites.map((site) => ({
        ...site,
        draughtLines: site.draughtLines?.filter((line) => !linkedProductIds.has(line.productId)),
      })),
    }));
    return true;
  };
  const recipeStockChanges = (ingredients: RecipeIngredient[]) => {
    const changes = new Map<string, number>();
    for (const ingredient of ingredients) {
      const product = data.products.find((item) => item.id === ingredient.productId && !item.archived);
      if (!product || !recipeIngredientStockUnits(product, ingredient.quantityMl)) return null;
      changes.set(product.id, (changes.get(product.id) ?? 0) + recipeIngredientStockUnits(product, ingredient.quantityMl));
    }
    return changes;
  };
  const canUseRecipeSite = (targetSiteId: string) => allowedSiteIds.includes(targetSiteId) && data.sites.some((site) => site.id === targetSiteId);
  const recordCocktailBatch = (recipeId: string, targetSiteId: string) => {
    if (!can(role, "record-recipes", rolePermissionOverrides) || !canUseRecipeSite(targetSiteId)) return false;
    const recipe = data.cocktailRecipes.find((item) => item.id === recipeId);
    const changes = recipe ? recipeStockChanges(recipe.premixIngredients) : null;
    if (!recipe || !changes || Array.from(changes).some(([productId, quantity]) => (data.products.find((item) => item.id === productId)?.stock[targetSiteId] ?? 0) < quantity)) return false;
    const actor = memberName;
    const yieldMl = cocktailPremixYieldMl(recipe, data.products);
    const batch: CocktailBatchRecord = { id: crypto.randomUUID(), date: new Date().toISOString().slice(0, 10), siteId: targetSiteId, yieldMl, preparedBy: actor };
    setData((current) => ({
      ...current,
      products: current.products.map((product) => {
        const quantity = changes.get(product.id);
        return quantity === undefined ? product : { ...product, stock: { ...product.stock, [targetSiteId]: Number(Math.max(0, product.stock[targetSiteId] - quantity).toFixed(4)) } };
      }),
      cocktailRecipes: current.cocktailRecipes.map((item) => item.id !== recipeId ? item : {
        ...item,
        premixStockMlBySite: { ...item.premixStockMlBySite, [targetSiteId]: (item.premixStockMlBySite[targetSiteId] ?? 0) + yieldMl },
        batches: [batch, ...item.batches],
      }),
    }));
    return true;
  };
  const recordCocktailServings = (recipeId: string, targetSiteId: string, servings: number) => {
    if (!can(role, "record-recipes", rolePermissionOverrides) || !canUseRecipeSite(targetSiteId) || !Number.isInteger(servings) || servings <= 0) return false;
    const recipe = data.cocktailRecipes.find((item) => item.id === recipeId);
    if (!recipe || (recipe.premixStockMlBySite[targetSiteId] ?? 0) < premixMlPerCocktail(recipe) * servings) return false;
    const mixerIngredients = recipe.servingIngredients.map((ingredient) => ({ ...ingredient, quantityMl: ingredient.quantityMl * servings }));
    const changes = recipeStockChanges(mixerIngredients);
    if (!changes || Array.from(changes).some(([productId, quantity]) => (data.products.find((item) => item.id === productId)?.stock[targetSiteId] ?? 0) < quantity)) return false;
    const actor = memberName;
    const serve: CocktailServeRecord = { id: crypto.randomUUID(), date: new Date().toISOString().slice(0, 10), siteId: targetSiteId, servings, servedBy: actor };
    setData((current) => ({
      ...current,
      products: current.products.map((product) => {
        const quantity = changes.get(product.id);
        return quantity === undefined ? product : { ...product, stock: { ...product.stock, [targetSiteId]: Number(Math.max(0, product.stock[targetSiteId] - quantity).toFixed(4)) } };
      }),
      cocktailRecipes: current.cocktailRecipes.map((item) => item.id !== recipeId ? item : {
        ...item,
        premixStockMlBySite: { ...item.premixStockMlBySite, [targetSiteId]: Math.max(0, (item.premixStockMlBySite[targetSiteId] ?? 0) - premixMlPerCocktail(recipe) * servings) },
        serves: [serve, ...item.serves],
      }),
    }));
    return true;
  };
  const setProductArchived = (productId: string, archived: boolean) => {
    if (role !== "Group Admin" || !can(role, "edit", rolePermissionOverrides)) return false;
    const target = data.products.find((product) => product.id === productId);
    if (!target || Boolean(target.archived) === archived) return false;
    setData((current) => ({
      ...current,
      products: current.products.map((product) => product.id === productId ? { ...product, archived } : product),
      sites: archived
        ? current.sites.map((site) => ({
            ...site,
            draughtLines: site.draughtLines?.filter((line) => line.productId !== productId),
          }))
        : current.sites,
    }));
    return true;
  };
  const setSupplierArchived = (supplierId: string, archived: boolean) => {
    if (role !== "Group Admin" || !can(role, "edit", rolePermissionOverrides)) return false;
    const target = data.suppliers.find((supplier) => supplier.id === supplierId);
    if (!target || Boolean(target.archived) === archived) return false;
    if (archived && data.suppliers.filter((supplier) => !supplier.archived).length <= 1) return false;
    const replacement = archived
      ? data.suppliers.find((supplier) => supplier.id !== supplierId && !supplier.archived)
      : target;
    setData((current) => {
      const nextSuppliers = current.suppliers.map((supplier) => supplier.id === supplierId ? { ...supplier, archived } : supplier);
      return {
        ...current,
        suppliers: nextSuppliers,
        sites: current.sites.map((site) => ({
          ...site,
          suppliers: nextSuppliers.filter((supplier) => !supplier.archived && supplier.sites.includes(site.id)).length,
        })),
      };
    });
    if (archived && lastSupplierId === supplierId && replacement) setLastSupplierState(replacement.id);
    if (!archived && !data.suppliers.some((supplier) => !supplier.archived)) setLastSupplierState(supplierId);
    return true;
  };
  const addSite = (site: Site, supplierIds: string[]) => {
    if (role !== "Group Admin" || data.sites.some((item) => item.id === site.id || item.name.trim().toLowerCase() === site.name.trim().toLowerCase())) return false;
    setData((current) => ({
      ...current,
      sites: [...current.sites, { ...site, suppliers: supplierIds.length, draughtLines: [] }],
      suppliers: current.suppliers.map((supplier) => supplierIds.includes(supplier.id) ? { ...supplier, sites: [...new Set([...supplier.sites, site.id])] } : supplier),
      products: current.products.map((product) => ({ ...product, stock: { ...product.stock, [site.id]: 0 }, opening: { ...product.opening, [site.id]: 0 } })),
    }));
    return true;
  };
  const updateSiteManager = (siteId: string, managerUserId: string | null) => {
    if (!can(role, "edit", rolePermissionOverrides) || !data.sites.some((site) => site.id === siteId)) return false;
    const manager = managerUserId ? data.users.find((user) => user.id === managerUserId && user.status === "Active") : undefined;
    if (managerUserId && !manager) return false;
    setData((current) => ({
      ...current,
      sites: current.sites.map((site) => site.id === siteId ? { ...site, manager: manager?.name ?? "Not assigned" } : site),
    }));
    return true;
  };
  const updateSiteDraughtLines = (siteId: string, lines: SiteDraughtLine[]) => {
    const site = data.sites.find((item) => item.id === siteId);
    if (!site || !allowedSiteIds.includes(siteId) || !can(role, "edit", rolePermissionOverrides)) return false;
    const eligibleIds = new Set(productsForPubDraught(data.products, data.suppliers, siteId).map((product) => product.id));
    if (!validPubDraughtSetup(lines, site.draughtLines ?? [], eligibleIds)) return false;
    setData((current) => ({
      ...current,
      sites: current.sites.map((item) => item.id === siteId ? { ...item, draughtLines: lines } : item),
    }));
    return true;
  };
  const deleteSite = (id: string) => {
    if (data.transfers.some((transfer) => transfer.status === "Pending" && (transfer.fromSiteId === id || transfer.toSiteId === id))) { toast.error("Resolve this pub’s pending transfers before removing it."); return false; }
    if (role !== "Group Admin" || data.sites.length <= 1 || !data.sites.some((site) => site.id === id)) return false;
    setData((current) => ({
      ...current,
      sites: current.sites.filter((site) => site.id !== id),
      suppliers: current.suppliers.map((supplier) => ({ ...supplier, sites: supplier.sites.filter((siteId) => siteId !== id) })),
      documents: current.documents.filter((document) => document.siteId !== id),
      counts: current.counts.filter((count) => count.siteId !== id),
      transfers: current.transfers.filter((transfer) => transfer.fromSiteId !== transfer.toSiteId || (transfer.fromSiteId !== id && transfer.toSiteId !== id)),
      weeklySales: current.weeklySales.filter((record) => record.siteId !== id),
      users: current.users.map((user) => ({ ...user, sites: user.sites.filter((siteId) => siteId !== id) })),
      products: current.products.map((product) => {
        const stock = { ...product.stock };
        const opening = { ...product.opening };
        const parBySite = { ...product.parBySite };
        delete stock[id];
        delete opening[id];
        delete parBySite[id];
        return { ...product, stock, opening, parBySite };
      }),
      cocktailRecipes: current.cocktailRecipes.map((recipe) => {
        const premixStockMlBySite = { ...recipe.premixStockMlBySite };
        delete premixStockMlBySite[id];
        return { ...recipe, premixStockMlBySite };
      }),
    }));
    setReviewDraftsState((current) => current.filter((draft) => draft.document.siteId !== id));
    data.documents.filter((document) => document.siteId === id && document.sourcePhotoId).forEach((document) => {
      void deleteDocumentPhoto(document.sourcePhotoId as string).catch(() => undefined);
    });
    if (siteId === id) setSiteState(DEFAULT_SITE);
    return true;
  };
  const inviteUser = useCallback(async (person: { name: string; email: string; role: Role; sites: string[] }) => {
    const result = await createCellarInvite({ name: person.name, email: person.email, role: person.role, siteIds: person.sites }, groupId);
    setData((current) => ({ ...current, users: result.roster }));
    return { inviteUrl: result.inviteUrl, emailSent: result.emailSent };
  }, [groupId]);
  const updateUserRole = async (id: string, nextRole: Role, sites?: string[]) => {
    const target = data.users.find((person) => person.id === id);
    if (!target) return;
    const roster = await updateCellarMember({ id, role: nextRole, siteIds: sites ?? target.sites }, groupId);
    setData((current) => ({ ...current, users: roster }));
  };
  const removeUser = async (id: string) => {
    const target = data.users.find((user) => user.id === id);
    if (!target) return false;
    const roster = await removeCellarMember(id, groupId);
    setData((current) => ({
      ...current,
      users: roster,
      sites: current.sites.map((site) => site.manager === target.name ? { ...site, manager: "Not assigned" } : site),
    }));
    return true;
  };
  const setThreshold = (threshold: number) => setData((current) => ({ ...current, threshold }));
  const replaceWeeklySales = (records: WeeklyProductSale[]) => {
    const importedKeys = new Set(records.map((record) => `${record.weekStart}:${record.siteId}`));
    const keyedRecords = new Map(records.map((record) => [`${record.weekStart}:${record.siteId}:${record.productId}`, record]));
    setData((current) => ({
      ...current,
      weeklySales: current.weeklySales.map((record) => {
        if (!importedKeys.has(`${record.weekStart}:${record.siteId}`)) return record;
        const imported = keyedRecords.get(`${record.weekStart}:${record.siteId}:${record.productId}`);
        return imported ? { ...record, unitsSold: imported.unitsSold, netSales: imported.netSales, salesSource: "square-csv" } : { ...record, unitsSold: 0, netSales: 0, salesSource: "square-csv" };
      }),
    }));
  };
  const viewData = useMemo(() => {
    const recipeProducts = data.cocktailRecipes
      .filter((recipe) => !data.products.some((product) => product.recipeId === recipe.id))
      .map((recipe) => recipeProduct(recipe, data.products, can(role, "view-prices", rolePermissionOverrides)));
    return recipeProducts.length ? { ...data, products: [...data.products, ...recipeProducts] } : data;
  }, [data, role, rolePermissionOverrides]);
  const value = useMemo<CellarBookContextValue>(() => ({
    data: viewData,
    role,
    siteId,
    allowedSiteIds,
    memberName,
    memberEmail,
    memberId,
    groupName,
    operations,
    reviewDrafts,
    lastSupplierId,
    ready,
    groupId,
    saveStatus,
    retrySave,
    flushSave,
    refreshWorkspace,
    canDo: (action) => can(role, action, rolePermissionOverrides),
    canForRole: (targetRole, action) => can(targetRole, action, rolePermissionOverrides),
    rolePermissionOverrides,
    setRolePermission,
    setSiteId,
    setOperations,
    setLastSupplierId,
    setReviewDrafts,
    updateReviewDraft,
    saveReviewDraft,
    approveDocument,
    setDocumentStatus,
    updateDocument,
    addDocument,
    addComment,
    deleteDocument,
    addCount,
    updateCount,
    completeCount,
    setStockCountProductSold,
    deleteCount,
    addStockTransfer,
    addSupplier,
    updateSupplier,
    addProduct,
    resolveCountItem,
    updateProduct,
    updateSitePar,
    recordWastage,
    saveCocktailRecipe,
    deleteCocktailRecipe,
    recordCocktailBatch,
    recordCocktailServings,
    setProductArchived,
    setSupplierArchived,
    addSite,
    updateSiteManager,
    updateSiteDraughtLines,
    deleteSite,
    inviteUser,
    refreshTeam: (roster) => setData((current) => ({ ...current, users: roster })),
    updateUserRole,
    removeUser,
    setThreshold,
    replaceWeeklySales,
  }), [data, viewData, role, siteId, allowedSiteIds, memberName, memberEmail, memberId, groupName, operations, reviewDrafts, lastSupplierId, rolePermissionOverrides, ready, groupId, saveStatus, retrySave, flushSave, refreshWorkspace, inviteUser]);

  return <CellarBookContext.Provider value={value}>{children}</CellarBookContext.Provider>;
}

export function useCellarBook() {
  const context = useContext(CellarBookContext);
  if (!context) throw new Error("CellarBookProvider is missing.");
  return context;
}
