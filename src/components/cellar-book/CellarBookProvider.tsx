"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import {
  can,
  createInitialState,
  getDefaultDraughtLines,
  normaliseRolePermissionOverrides,
  permissionActions,
  productUnitLabel,
  roles,
  sites,
  stockUnitVolumeMl,
  suppliers,
  upgradeDemoMetrics,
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
  type StockCount,
  type StockTransfer,
  type TeamMember,
  type UploadReviewDraft,
  type WeeklyProductSale,
} from "@/lib/cellar-data";
import { clearDocumentPhotos, deleteDocumentPhoto } from "@/lib/cellar-attachments";

const STORAGE_KEY = "cellarbook-demo-v1";
const DEFAULT_SITE = "group";

interface CellarBookContextValue {
  data: CellarState;
  role: Role;
  siteId: string;
  reviewDrafts: UploadReviewDraft[];
  lastSupplierId: string;
  ready: boolean;
  canDo: (action: Parameters<typeof can>[1]) => boolean;
  canForRole: (role: Role, action: PermissionAction) => boolean;
  rolePermissionOverrides: RolePermissionOverrides;
  setRolePermission: (role: Role, action: PermissionAction, allowed: boolean) => void;
  setRole: (role: Role) => void;
  setSiteId: (siteId: string) => void;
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
  completeCount: (count: StockCount) => void;
  addStockTransfer: (input: Omit<StockTransfer, "id" | "unit" | "transferredBy">) => boolean;
  addProduct: (product: Product) => void;
  updateProduct: (product: Product) => void;
  saveCocktailRecipe: (recipe: CocktailRecipe) => boolean;
  recordCocktailBatch: (recipeId: string, siteId: string) => boolean;
  recordCocktailServings: (recipeId: string, siteId: string, servings: number) => boolean;
  setProductArchived: (productId: string, archived: boolean) => boolean;
  setSupplierArchived: (supplierId: string, archived: boolean) => boolean;
  addSite: (site: Site, supplierIds: string[]) => boolean;
  updateSiteManager: (siteId: string, managerUserId: string | null) => boolean;
  updateSiteDraughtLines: (siteId: string, lines: SiteDraughtLine[]) => boolean;
  deleteSite: (siteId: string) => boolean;
  inviteUser: (user: TeamMember) => void;
  updateUserRole: (id: string, role: Role) => void;
  removeUser: (id: string) => boolean;
  setThreshold: (threshold: number) => void;
  replaceWeeklySales: (records: WeeklyProductSale[]) => void;
  resetDemo: () => void;
}

const CellarBookContext = createContext<CellarBookContextValue | null>(null);

export function CellarBookProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<CellarState>(createInitialState);
  const [role, setRoleState] = useState<Role>(roles[0]);
  const [siteId, setSiteState] = useState(DEFAULT_SITE);
  const [reviewDrafts, setReviewDraftsState] = useState<UploadReviewDraft[]>([]);
  const [lastSupplierId, setLastSupplierState] = useState("greene-king");
  const [rolePermissionOverrides, setRolePermissionOverrides] = useState<RolePermissionOverrides>({});
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<{ data: CellarState; role: Role; siteId: string; reviewDrafts: UploadReviewDraft[]; lastSupplierId: string; rolePermissionOverrides: unknown }>;
        if (parsed.data?.documents && parsed.data.products) {
          const restoredData = upgradeDemoMetrics(parsed.data);
          const loadedProducts = restoredData.products;
          const loadedSites = Array.isArray(restoredData.sites) ? restoredData.sites : sites;
          setData({
            ...restoredData,
            sites: loadedSites.map((site) => ({
              ...site,
              draughtLines: Array.isArray(site.draughtLines)
                ? site.draughtLines.filter((line) => loadedProducts.some((product) => product.id === line.productId && product.category === "Draught" && !product.archived))
                : getDefaultDraughtLines(site.id, loadedProducts),
            })),
            suppliers: Array.isArray(restoredData.suppliers) ? restoredData.suppliers : suppliers.map((supplier) => ({ ...supplier, sites: [...supplier.sites], categories: [...supplier.categories] })),
            transfers: Array.isArray(restoredData.transfers) ? restoredData.transfers : [],
            weeklySales: Array.isArray(restoredData.weeklySales) ? restoredData.weeklySales : createInitialState().weeklySales,
          });
        }
        if (parsed.role && roles.includes(parsed.role)) setRoleState(parsed.role);
        if (parsed.siteId && (parsed.siteId === DEFAULT_SITE || parsed.data?.sites?.some((site) => site.id === parsed.siteId) || (!parsed.data?.sites && sites.some((site) => site.id === parsed.siteId)))) setSiteState(parsed.siteId);
        if (Array.isArray(parsed.reviewDrafts)) setReviewDraftsState(parsed.reviewDrafts);
        if (parsed.lastSupplierId) setLastSupplierState(parsed.lastSupplierId);
        setRolePermissionOverrides(normaliseRolePermissionOverrides(parsed.rolePermissionOverrides));
      }
    } catch {
      window.localStorage.removeItem(STORAGE_KEY);
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ data, role, siteId, reviewDrafts, lastSupplierId, rolePermissionOverrides }));
  }, [data, role, siteId, reviewDrafts, lastSupplierId, rolePermissionOverrides, ready]);

  const setRole = (nextRole: Role) => {
    setRoleState(nextRole);
    if (nextRole === "Site Manager") setSiteState("york");
    else if (nextRole === "Bar Supervisor") setSiteState("leeds");
    else if (nextRole === "Area Manager" || nextRole === "Stock Taker") setSiteState("leeds");
  };

  const setSiteId = (nextSiteId: string) => setSiteState(nextSiteId);
  const setRolePermission = (targetRole: Role, action: PermissionAction, allowed: boolean) => {
    if (role !== "Group Admin" || targetRole === "Group Admin" || !permissionActions.includes(action)) return;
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
      const actor = current.users.find((user) => user.role === role)?.name ?? "Demo user";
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
    const allowedSiteIds = role === "Site Manager" ? ["york"] : role === "Bar Supervisor" ? ["leeds"] : role === "Area Manager" || role === "Stock Taker" ? ["leeds", "york"] : ["leeds", "york", "harrogate"];
    if (!allowedSiteIds.includes(draft.document.siteId)) return null;
    const timestamp = new Date().toISOString();
    const actor = data.users.find((user) => user.role === role)?.name ?? "Demo user";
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
      uploadedBy: "Demo user",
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
  const completeCount = (count: StockCount) => {
    setData((current) => ({
      ...current,
      counts: current.counts.map((item) => item.id === count.id ? { ...count, status: "Complete" } : item),
      products: current.products.map((product) => count.quantities[product.id] === undefined ? product : { ...product, stock: { ...product.stock, [count.siteId]: count.quantities[product.id] } }),
    }));
  };
  const addStockTransfer = (input: Omit<StockTransfer, "id" | "unit" | "transferredBy">) => {
    if (!can(role, "transfer-stock", rolePermissionOverrides) || input.fromSiteId === input.toSiteId || !input.date || !Number.isFinite(input.quantity) || input.quantity <= 0) return false;
    if (role === "Site Manager" && input.fromSiteId !== siteId && input.toSiteId !== siteId) return false;
    if (!data.sites.some((site) => site.id === input.fromSiteId) || !data.sites.some((site) => site.id === input.toSiteId)) return false;
    const product = data.products.find((item) => item.id === input.productId);
    if (!product || product.archived || (product.stock[input.fromSiteId] ?? 0) < input.quantity) return false;
    const transfer: StockTransfer = {
      ...input,
      id: crypto.randomUUID(),
      unit: productUnitLabel(product),
      transferredBy: data.users.find((user) => user.role === role)?.name ?? "Demo user",
      notes: input.notes.trim(),
    };
    setData((current) => {
      const currentProduct = current.products.find((item) => item.id === transfer.productId);
      if (!currentProduct || currentProduct.archived || (currentProduct.stock[transfer.fromSiteId] ?? 0) < transfer.quantity) return current;
      const sourceBalance = currentProduct.stock[transfer.fromSiteId] ?? 0;
      const destinationBalance = currentProduct.stock[transfer.toSiteId] ?? 0;
      return {
        ...current,
        transfers: [transfer, ...current.transfers],
        products: current.products.map((item) => item.id !== transfer.productId ? item : {
          ...item,
          stock: {
            ...item.stock,
            [transfer.fromSiteId]: Number((sourceBalance - transfer.quantity).toFixed(4)),
            [transfer.toSiteId]: Number((destinationBalance + transfer.quantity).toFixed(4)),
          },
        }),
      };
    });
    return true;
  };
  const addProduct = (product: Product) => setData((current) => ({ ...current, products: [...current.products, product] }));
  const updateProduct = (product: Product) => setData((current) => ({ ...current, products: current.products.map((item) => item.id === product.id ? product : item) }));
  const saveCocktailRecipe = (recipe: CocktailRecipe) => {
    if (!can(role, "edit", rolePermissionOverrides) || !recipe.name.trim() || !recipe.premixIngredients.length || !recipe.servingIngredients.length || recipe.premixYieldMl <= 0 || recipe.measureMl <= 0) return false;
    setData((current) => ({
      ...current,
      cocktailRecipes: current.cocktailRecipes.some((item) => item.id === recipe.id)
        ? current.cocktailRecipes.map((item) => item.id === recipe.id ? { ...recipe, name: recipe.name.trim() } : item)
        : [...current.cocktailRecipes, { ...recipe, name: recipe.name.trim() }],
    }));
    return true;
  };
  const recipeStockChanges = (ingredients: RecipeIngredient[]) => {
    const changes = new Map<string, number>();
    for (const ingredient of ingredients) {
      const product = data.products.find((item) => item.id === ingredient.productId && !item.archived);
      const volumePerUnit = product ? stockUnitVolumeMl(product) : undefined;
      if (!product || !volumePerUnit || ingredient.quantityMl <= 0) return null;
      changes.set(product.id, (changes.get(product.id) ?? 0) + ingredient.quantityMl / volumePerUnit);
    }
    return changes;
  };
  const canUseRecipeSite = (targetSiteId: string) => {
    const allowedSiteIds = role === "Site Manager" ? ["york"] : role === "Bar Supervisor" ? ["leeds"] : role === "Area Manager" || role === "Stock Taker" ? ["leeds", "york"] : data.sites.map((site) => site.id);
    return allowedSiteIds.includes(targetSiteId) && data.sites.some((site) => site.id === targetSiteId);
  };
  const recordCocktailBatch = (recipeId: string, targetSiteId: string) => {
    if (!can(role, "record-wastage", rolePermissionOverrides) || !canUseRecipeSite(targetSiteId)) return false;
    const recipe = data.cocktailRecipes.find((item) => item.id === recipeId);
    const changes = recipe ? recipeStockChanges(recipe.premixIngredients) : null;
    if (!recipe || !changes || Array.from(changes).some(([productId, quantity]) => (data.products.find((item) => item.id === productId)?.stock[targetSiteId] ?? 0) < quantity)) return false;
    const actor = data.users.find((user) => user.role === role)?.name ?? "Demo user";
    const batch: CocktailBatchRecord = { id: crypto.randomUUID(), date: new Date().toISOString().slice(0, 10), siteId: targetSiteId, yieldMl: recipe.premixYieldMl, preparedBy: actor };
    setData((current) => ({
      ...current,
      products: current.products.map((product) => {
        const quantity = changes.get(product.id);
        return quantity === undefined ? product : { ...product, stock: { ...product.stock, [targetSiteId]: Number(Math.max(0, product.stock[targetSiteId] - quantity).toFixed(4)) } };
      }),
      cocktailRecipes: current.cocktailRecipes.map((item) => item.id !== recipeId ? item : {
        ...item,
        premixStockMlBySite: { ...item.premixStockMlBySite, [targetSiteId]: (item.premixStockMlBySite[targetSiteId] ?? 0) + item.premixYieldMl },
        batches: [batch, ...item.batches],
      }),
    }));
    return true;
  };
  const recordCocktailServings = (recipeId: string, targetSiteId: string, servings: number) => {
    if (!can(role, "record-wastage", rolePermissionOverrides) || !canUseRecipeSite(targetSiteId) || !Number.isInteger(servings) || servings <= 0) return false;
    const recipe = data.cocktailRecipes.find((item) => item.id === recipeId);
    if (!recipe || (recipe.premixStockMlBySite[targetSiteId] ?? 0) < recipe.measureMl * servings) return false;
    const mixerIngredients = recipe.servingIngredients.map((ingredient) => ({ ...ingredient, quantityMl: ingredient.quantityMl * servings }));
    const changes = recipeStockChanges(mixerIngredients);
    if (!changes || Array.from(changes).some(([productId, quantity]) => (data.products.find((item) => item.id === productId)?.stock[targetSiteId] ?? 0) < quantity)) return false;
    const actor = data.users.find((user) => user.role === role)?.name ?? "Demo user";
    const serve: CocktailServeRecord = { id: crypto.randomUUID(), date: new Date().toISOString().slice(0, 10), siteId: targetSiteId, servings, servedBy: actor };
    setData((current) => ({
      ...current,
      products: current.products.map((product) => {
        const quantity = changes.get(product.id);
        return quantity === undefined ? product : { ...product, stock: { ...product.stock, [targetSiteId]: Number(Math.max(0, product.stock[targetSiteId] - quantity).toFixed(4)) } };
      }),
      cocktailRecipes: current.cocktailRecipes.map((item) => item.id !== recipeId ? item : {
        ...item,
        premixStockMlBySite: { ...item.premixStockMlBySite, [targetSiteId]: Math.max(0, (item.premixStockMlBySite[targetSiteId] ?? 0) - recipe.measureMl * servings) },
        serves: [serve, ...item.serves],
      }),
    }));
    return true;
  };
  const setProductArchived = (productId: string, archived: boolean) => {
    if (!can(role, "edit", rolePermissionOverrides)) return false;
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
    if (!can(role, "edit", rolePermissionOverrides)) return false;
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
    if (!can(role, "edit", rolePermissionOverrides) || !data.sites.some((site) => site.id === siteId)) return false;
    const validLines = lines.filter((line, index) =>
      lines.findIndex((candidate) => candidate.productId === line.productId) === index
      && data.products.some((product) => product.id === line.productId && product.category === "Draught" && !product.archived)
      && Number.isFinite(line.cleaningPints)
      && line.cleaningPints > 0,
    );
    setData((current) => ({
      ...current,
      sites: current.sites.map((site) => site.id === siteId ? { ...site, draughtLines: validLines } : site),
    }));
    return true;
  };
  const deleteSite = (id: string) => {
    if (role !== "Group Admin" || data.sites.length <= 1 || !data.sites.some((site) => site.id === id)) return false;
    setData((current) => ({
      ...current,
      sites: current.sites.filter((site) => site.id !== id),
      suppliers: current.suppliers.map((supplier) => ({ ...supplier, sites: supplier.sites.filter((siteId) => siteId !== id) })),
      documents: current.documents.filter((document) => document.siteId !== id),
      counts: current.counts.filter((count) => count.siteId !== id),
      transfers: current.transfers.filter((transfer) => transfer.fromSiteId !== id && transfer.toSiteId !== id),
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
  const inviteUser = (user: TeamMember) => {
    if (!can(role, "manage-users", rolePermissionOverrides)) return;
    setData((current) => ({ ...current, users: [...current.users, user] }));
  };
  const updateUserRole = (id: string, nextRole: Role) => {
    if (!can(role, "manage-users", rolePermissionOverrides)) return;
    setData((current) => ({ ...current, users: current.users.map((user) => user.id === id ? { ...user, role: nextRole } : user) }));
  };
  const removeUser = (id: string) => {
    if (!can(role, "manage-users", rolePermissionOverrides)) return false;
    const target = data.users.find((user) => user.id === id);
    if (!target || (target.role === "Group Admin" && data.users.filter((user) => user.role === "Group Admin").length <= 1)) return false;
    setData((current) => ({
      ...current,
      users: current.users.filter((user) => user.id !== id),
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
  const resetDemo = () => {
    window.localStorage.removeItem(STORAGE_KEY);
    window.localStorage.removeItem("cellarbook-operations-v1");
    setData(createInitialState());
    setRoleState("Group Admin");
    setSiteState(DEFAULT_SITE);
    setReviewDraftsState([]);
    setLastSupplierState("greene-king");
    setRolePermissionOverrides({});
    void clearDocumentPhotos().catch(() => undefined);
  };

  const value = useMemo<CellarBookContextValue>(() => ({
    data,
    role,
    siteId,
    reviewDrafts,
    lastSupplierId,
    ready,
    canDo: (action) => can(role, action, rolePermissionOverrides),
    canForRole: (targetRole, action) => can(targetRole, action, rolePermissionOverrides),
    rolePermissionOverrides,
    setRolePermission,
    setRole,
    setSiteId,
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
    addStockTransfer,
    addProduct,
    updateProduct,
    saveCocktailRecipe,
    recordCocktailBatch,
    recordCocktailServings,
    setProductArchived,
    setSupplierArchived,
    addSite,
    updateSiteManager,
    updateSiteDraughtLines,
    deleteSite,
    inviteUser,
    updateUserRole,
    removeUser,
    setThreshold,
    replaceWeeklySales,
    resetDemo,
  }), [data, role, siteId, reviewDrafts, lastSupplierId, rolePermissionOverrides, ready]);

  return <CellarBookContext.Provider value={value}>{children}</CellarBookContext.Provider>;
}

export function useCellarBook() {
  const context = useContext(CellarBookContext);
  if (!context) throw new Error("CellarBookProvider is missing.");
  return context;
}
