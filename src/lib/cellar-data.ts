import { seedWeeklyProductSales } from "@/lib/cellar-sales";

export type Role =
  | "Group Admin"
  | "Area Manager"
  | "Site Manager"
  | "Stock Taker"
  | "Bar Supervisor"
  | "Bar Staff";

export type DocumentType = "Delivery note" | "Credit note" | "Invoice";
export type DocumentStatus = "Uploaded" | "Scanning" | "Needs review" | "Approved" | "Disputed";
export type StockCategory = "Draught" | "Bottled Beer" | "Cider" | "Alcopops" | "Spirits" | "Wine" | "Soft Drinks" | "Food" | "Consumables" | "Cocktail mixes";

export const stockCategories: StockCategory[] = ["Draught", "Bottled Beer", "Cider", "Alcopops", "Spirits", "Wine", "Soft Drinks", "Food", "Consumables", "Cocktail mixes"];
export const bottledDrinkCategories: StockCategory[] = ["Bottled Beer", "Cider", "Alcopops"];
export const IN_HOUSE_SUPPLIER_ID = "__house-made__";

export interface SiteDraughtLine {
  productId: string;
  cleaningPints: number;
}

export interface Site {
  id: string;
  name: string;
  town: string;
  address: string;
  manager: string;
  suppliers: number;
  draughtLines?: SiteDraughtLine[];
  /** Products not sold here; only affects new stocktake ranges. */
  stockCountExcludedProductIds?: string[];
}

export interface Supplier {
  id: string;
  name: string;
  archived?: boolean;
  accountNumber: string;
  categories: StockCategory[];
  sites: string[];
  spend: number;
  lastDelivery: string;
  alert?: string;
}

export interface Product {
  id: string;
  recipeId?: string;
  name: string;
  flavour?: string;
  archived?: boolean;
  category: StockCategory;
  spiritType?: "Vodka" | "Gin" | "Rum" | "Whisky" | "Tequila" | "Brandy" | "Liqueurs" | "Other spirits";
  draughtType?: "Draught beer" | "Draught cider" | "Cask ale";
  pack: string;
  unit: string;
  bottlesPerCase?: number;
  containerMl?: number;
  postMixWaterParts?: number;
  par: number;
  parBySite?: Record<string, number>;
  cost: number;
  supplierId: string;
  stock: Record<string, number>;
  opening: Record<string, number>;
}

export function productLabel(product: Pick<Product, "name" | "flavour">): string {
  const flavour = product.flavour?.trim();
  return flavour ? `${product.name} · ${flavour}` : product.name;
}

export function inferContainerMl(pack: string): number | undefined {
  const match = pack.match(/(\d+(?:\.\d+)?)\s*(ml|cl|l)\b/i);
  if (!match) return undefined;
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  return amount * (unit === "cl" ? 10 : unit === "l" ? 1000 : 1);
}

export function inferCaseSize(pack: string): number | undefined {
  const match = pack.match(/(\d+)\s*(?:×|x)\s*\d+(?:\.\d+)?\s*(?:ml|cl|l)\b/i)
    ?? pack.match(/(?:×|x)\s*(\d+)\b/i);
  return match ? Number(match[1]) : undefined;
}

export function productUnitLabel(product: Product): string {
  return product.unit === "case" && product.bottlesPerCase ? `case of ${product.bottlesPerCase}` : product.unit;
}

export function suggestedOrderQuantity(_product: Product, onHand: number, par: number): number {
  const shortfall = Math.max(0, par - onHand);
  // Ignore binary decimal noise (e.g. 4.4 - 1.4) before rounding up.
  return Math.ceil(Number(shortfall.toFixed(10)));
}

export function stockUnitVolumeMl(product: Product): number | undefined {
  if (product.unit === "litre") return 1000;
  const containerMl = product.containerMl ?? inferContainerMl(product.pack);
  if (!containerMl) return undefined;
  if (product.unit !== "case") return containerMl;
  const caseSize = product.bottlesPerCase ?? inferCaseSize(product.pack);
  return caseSize ? containerMl * caseSize : undefined;
}

export function postMixDilutionFactor(product: Product): number {
  const waterParts = product.category === "Soft Drinks" && product.unit === "litre"
    ? Math.max(0, product.postMixWaterParts ?? 0)
    : 0;
  return 1 + waterParts;
}

export function recipeIngredientCost(product: Product, finishedVolumeMl: number): number {
  const volumePerUnit = stockUnitVolumeMl(product);
  if (!volumePerUnit || finishedVolumeMl <= 0) return 0;
  return product.cost * finishedVolumeMl / postMixDilutionFactor(product) / volumePerUnit;
}

export function recipeIngredientStockUnits(product: Product, finishedVolumeMl: number): number {
  const volumePerUnit = stockUnitVolumeMl(product);
  if (!volumePerUnit || finishedVolumeMl <= 0) return 0;
  return finishedVolumeMl / postMixDilutionFactor(product) / volumePerUnit;
}

export interface RecipeIngredient {
  productId: string;
  quantityMl: number;
}

export interface CocktailBatchRecord {
  id: string;
  date: string;
  siteId: string;
  yieldMl: number;
  preparedBy: string;
}

export interface CocktailServeRecord {
  id: string;
  date: string;
  siteId: string;
  servings: number;
  servedBy: string;
}

export interface CocktailRecipe {
  kind?: "cocktail" | "shot";
  id: string;
  name: string;
  premixYieldMl: number;
  premixIngredients: RecipeIngredient[];
  measureMl: number;
  cocktailsPerMeasure?: number;
  servingIngredients: RecipeIngredient[];
  premixStockMlBySite: Record<string, number>;
  batches: CocktailBatchRecord[];
  serves: CocktailServeRecord[];
}

export function cocktailPremixYieldMl(recipe: Pick<CocktailRecipe, "premixIngredients">, products: Product[]): number {
  return recipe.premixIngredients.reduce((total, ingredient) => {
    const product = products.find((item) => item.id === ingredient.productId);
    return total + ingredient.quantityMl * (product ? postMixDilutionFactor(product) : 1);
  }, 0);
}

export function parForSite(product: Product, siteId: string): number {
  return product.parBySite?.[siteId] ?? product.par;
}

export interface DocumentLine {
  id: string;
  description: string;
  productId: string | null;
  pack: string;
  quantity: number;
  unitCost: number;
  lineTotal: number;
  credit: boolean;
}

export interface DocumentAuditEntry {
  action: string;
  actor: string;
  timestamp: string;
}

export interface CellarDocument {
  id: string;
  sourcePhotoId?: string;
  date: string;
  deliveryDate: string;
  type: DocumentType;
  supplierId: string;
  number: string;
  siteId: string;
  accountNumber?: string;
  uploadedBy: string;
  status: DocumentStatus;
  lines: DocumentLine[];
  subtotal: number;
  vat: number;
  total: number;
  comments: string[];
  auditTrail?: DocumentAuditEntry[];
}

export interface UploadReviewDraft {
  id: string;
  filename: string;
  document: CellarDocument;
  source?: "scan" | "manual";
  extractedSupplierName?: string | null;
  extractionWarnings?: string[];
  reviewStatus?: "Unsaved" | "Saved as draft" | "Posted";
}

export interface TeamMember {
  allOrganisations?: boolean;
  id: string;
  name: string;
  email: string;
  role: Role;
  sites: string[];
  lastActive: string;
  status: "Active" | "Invited";
}

export interface StockCountLocation {
  id: string;
  name: string;
  quantities: Record<string, number>;
}

export interface UnlistedCountItem {
  id: string;
  name: string;
  pack: string;
  unit: string;
  category: StockCategory;
  quantities: Record<string, number>; // location ID -> quantity in the recorded unit
  productId?: string;
}

export interface StockCountAudit {
  id: string;
  actorId: string;
  actorName: string;
  at: string;
  action: "Started" | "Updated" | "Completed";
  changes: Array<{ productId: string; product: string; unit: string; area: string; before: number | null; after: number; checkedBefore: boolean; checkedAfter: boolean }>;
  removed: string[];
  restored: string[];
  areasChanged: boolean;
  notes?: string[];
}

export interface StockCount {
  /** Server completion timestamp; historical sheets fall back to completion audit/date. */
  completedAt?: string;
  largeVarianceAcknowledgement?: string;
  /** Frozen location eligibility for new sheets; absent on historical sheets. */
  cellarOnlyProductIds?: string[];
  cellarAreaId?: string;
  id: string;
  date: string;
  siteId: string;
  takenBy: string;
  type: "Full" | "Spot" | "Order check";
  status: "In progress" | "Complete";
  /** Optional for legacy sheets. quantities remains the pub-wide sum. */
  locations?: StockCountLocation[];
  unlistedItems?: UnlistedCountItem[];
  /** Removed lines retain their figures for undo, but do not reconcile stock. */
  excludedProductIds?: string[];
  /** Explicit product checks per location; absent on historical sheets. */
  progress?: Record<string, string[]>;
  completionReview?: string;
  /** Appended only on the server; read separately to avoid autosave conflicts. */
  audit?: StockCountAudit[];
  quantities: Record<string, number>;
  expected: Record<string, number>;
}

export interface StockTransfer {
  /** New handover records never post stock movements; legacy entries keep their behaviour. */
  recordOnly?: boolean;
  /** Missing status means a historical completed movement; never post it again. */
  status?: "Pending" | "Accepted" | "Rejected";
  fromSiteName?: string;
  toSiteName?: string;
  dispatchedById?: string;
  dispatchedAt?: string;
  receivedBy?: string;
  receivedById?: string;
  receivedAt?: string;
  /** Optional original individual-container entry; quantity remains canonical stock units. */
  itemQuantity?: number;
  itemsPerCase?: number;
  id: string;
  date: string;
  fromSiteId: string;
  fromLocation?: string;
  toSiteId: string;
  toLocation?: string;
  productId: string;
  quantity: number;
  unit: string;
  transferredBy: string;
  notes: string;
}

export interface WeeklyProductSale {
  weekStart: string;
  siteId: string;
  productId: string;
  unitsSold: number;
  netSales: number;
  catalogueCost?: number;
  openingStock: number;
  deliveriesIn: number;
  creditsOut: number;
  transfers: number;
  closingStock: number;
  salesSource?: "demo" | "square-csv";
}

export interface CellarState {
  sites: Site[];
  suppliers: Supplier[];
  documents: CellarDocument[];
  products: Product[];
  cocktailRecipes: CocktailRecipe[];
  counts: StockCount[];
  transfers: StockTransfer[];
  weeklySales: WeeklyProductSale[];
  demoMetricsVersion?: number;
  users: TeamMember[];
  threshold: number;
}

export const roles: Role[] = ["Group Admin", "Area Manager", "Site Manager", "Stock Taker", "Bar Supervisor", "Bar Staff"];

export const permissionActions = [
  "approve",
  "upload-any",
  "upload-delivery",
  "edit",
  "manage-users",
  "manage-products",
  "stock-take",
  "transfer-stock",
  "record-wastage",
  "record-cleaning",
  "record-recipes",
  "view-prices",
  "view-sites",
  "view-team",
] as const;

export type PermissionAction = typeof permissionActions[number];
export type RolePermissionOverrides = Partial<Record<Role, Partial<Record<PermissionAction, boolean>>>>;

export function normaliseRolePermissionOverrides(value: unknown): RolePermissionOverrides {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  const source = value as Record<string, unknown>;
  const result: RolePermissionOverrides = {};
  for (const role of roles) {
    const roleValue = source[role];
    if (typeof roleValue !== "object" || roleValue === null || Array.isArray(roleValue)) continue;
    const roleSource = roleValue as Record<string, unknown>;
    const permissions: Partial<Record<PermissionAction, boolean>> = {};
    for (const action of permissionActions) {
      if (typeof roleSource[action] === "boolean") permissions[action] = roleSource[action];
    }
    if (Object.keys(permissions).length) result[role] = permissions;
  }
  return result;
}

export const sites: Site[] = [
  { id: "leeds", name: "The Copper Kettle", town: "Leeds", address: "18 Call Lane, Leeds LS1 7ES", manager: "Helen Ward", suppliers: 6 },
  { id: "york", name: "The Old Ship", town: "York", address: "12 King’s Street, York YO1 8BH", manager: "Tom Fletcher", suppliers: 5 },
  { id: "harrogate", name: "The Crown & Anchor", town: "Harrogate", address: "4 Parliament Street, Harrogate HG1 2QU", manager: "Aisha Patel", suppliers: 6 },
];

export const suppliers: Supplier[] = [
  { id: "greene-king", name: "Greene King", accountNumber: "GK-48219", categories: ["Draught"], sites: ["leeds", "york", "harrogate"], spend: 12840.5, lastDelivery: "2026-11-09" },
  { id: "carlsberg", name: "Carlsberg Britvic", accountNumber: "CB-77305", categories: ["Draught", "Soft Drinks"], sites: ["leeds", "york", "harrogate"], spend: 9462.2, lastDelivery: "2026-11-08", alert: "Birra Moretti up 6.8%" },
  { id: "matthew-clark", name: "Matthew Clark", accountNumber: "MC-31864", categories: ["Spirits", "Wine"], sites: ["leeds", "york", "harrogate"], spend: 7835.74, lastDelivery: "2026-11-06" },
  { id: "booker", name: "Booker", accountNumber: "BK-10982", categories: ["Food", "Soft Drinks", "Consumables"], sites: ["leeds", "york"], spend: 4312.88, lastDelivery: "2026-11-05", alert: "2 unmatched lines" },
  { id: "brakes", name: "Brakes", accountNumber: "BR-55641", categories: ["Food"], sites: ["leeds", "york", "harrogate"], spend: 6210.16, lastDelivery: "2026-11-07" },
  { id: "paynes", name: "Payne’s Dairies", accountNumber: "PD-90427", categories: ["Food"], sites: ["leeds", "harrogate"], spend: 1848.92, lastDelivery: "2026-11-10" },
];

export const seedProducts: Product[] = [
  { id: "moretti", name: "Birra Moretti", category: "Draught", pack: "30L keg", unit: "keg", par: 8, cost: 120.47, supplierId: "carlsberg", stock: { leeds: 11, york: 7, harrogate: 9 }, opening: { leeds: 8, york: 6, harrogate: 7 } },
  { id: "guinness", name: "Guinness Draught", category: "Draught", pack: "11 gallon keg", unit: "keg", par: 6, cost: 160.99, supplierId: "greene-king", stock: { leeds: 8, york: 5, harrogate: 7 }, opening: { leeds: 6, york: 4, harrogate: 5 } },
  { id: "landlord", name: "Timothy Taylor Landlord", category: "Draught", pack: "9 gallon cask", unit: "cask", par: 5, cost: 126.68, supplierId: "greene-king", stock: { leeds: 6, york: 8, harrogate: 4 }, opening: { leeds: 5, york: 6, harrogate: 5 } },
  { id: "aspall", name: "Aspall Cyder", category: "Draught", pack: "30L keg", unit: "keg", par: 4, cost: 98.67, supplierId: "greene-king", stock: { leeds: 5, york: 4, harrogate: 4 }, opening: { leeds: 4, york: 3, harrogate: 3 } },
  { id: "coke", name: "Coca-Cola", category: "Soft Drinks", pack: "24 × 330ml", unit: "case", bottlesPerCase: 24, containerMl: 330, par: 10, cost: 24.34, supplierId: "carlsberg", stock: { leeds: 14, york: 11, harrogate: 12 }, opening: { leeds: 12, york: 10, harrogate: 10 } },
  { id: "tonic", name: "Fever-Tree Tonic", category: "Soft Drinks", pack: "24 × 200ml", unit: "case", bottlesPerCase: 24, containerMl: 200, par: 6, cost: 24.19, supplierId: "carlsberg", stock: { leeds: 7, york: 5, harrogate: 8 }, opening: { leeds: 5, york: 4, harrogate: 6 } },
  { id: "smirnoff", name: "Smirnoff Vodka", category: "Spirits", pack: "70cl × 6", unit: "case", bottlesPerCase: 6, containerMl: 700, par: 4, cost: 86.4, supplierId: "matthew-clark", stock: { leeds: 5, york: 3, harrogate: 4 }, opening: { leeds: 4, york: 3, harrogate: 3 } },
  { id: "hendricks", name: "Hendrick’s Gin", category: "Spirits", pack: "70cl bottle", unit: "bottle", containerMl: 700, par: 6, cost: 28.95, supplierId: "matthew-clark", stock: { leeds: 8, york: 5, harrogate: 7 }, opening: { leeds: 7, york: 4, harrogate: 6 } },
  { id: "rioja", name: "Campo Viejo Rioja", category: "Wine", pack: "75cl × 6", unit: "case", bottlesPerCase: 6, containerMl: 750, par: 4, cost: 46.98, supplierId: "matthew-clark", stock: { leeds: 5, york: 4, harrogate: 4 }, opening: { leeds: 4, york: 3, harrogate: 3 } },
  { id: "white-wine", name: "House White", category: "Wine", pack: "75cl bottle", unit: "bottle", containerMl: 750, par: 12, cost: 6.48, supplierId: "matthew-clark", stock: { leeds: 17, york: 13, harrogate: 15 }, opening: { leeds: 14, york: 12, harrogate: 12 } },
  { id: "crisps", name: "Pub crisps variety", category: "Food", pack: "48 × 25g", unit: "case", par: 3, cost: 28.73, supplierId: "booker", stock: { leeds: 4, york: 3, harrogate: 2 }, opening: { leeds: 3, york: 2, harrogate: 3 } },
  { id: "milk", name: "Whole milk", category: "Food", pack: "12 × 1L", unit: "case", par: 3, cost: 10.58, supplierId: "paynes", stock: { leeds: 4, york: 2, harrogate: 3 }, opening: { leeds: 3, york: 2, harrogate: 2 } },
  { id: "chips", name: "Skin-on chips", category: "Food", pack: "4 × 2.5kg", unit: "case", par: 5, cost: 138.6, supplierId: "brakes", stock: { leeds: 7, york: 5, harrogate: 6 }, opening: { leeds: 6, york: 4, harrogate: 4 } },
  { id: "napkins", name: "Recycled bar napkins", category: "Consumables", pack: "2000 pack", unit: "pack", par: 2, cost: 12.5, supplierId: "booker", stock: { leeds: 3, york: 2, harrogate: 3 }, opening: { leeds: 2, york: 2, harrogate: 2 } },
];

const people = ["Helen Ward", "Tom Fletcher", "Aisha Patel", "Sam Carter", "Jess Morgan", "Oliver Reed", "Mia Thompson", "Jack Ellis", "Ruby Shaw", "Noah Bennett", "Amira Khan", "Luca Brown"];
const documentSeeds: Array<[string, string, DocumentType, string, string, DocumentStatus, string[]]> = [
  ["2026-11-10", "2026-11-10", "Delivery note", "paynes", "PD-38192", "Needs review", ["milk"]],
  ["2026-11-09", "2026-11-09", "Invoice", "greene-king", "GK-88214", "Approved", ["guinness", "landlord"]],
  ["2026-11-09", "2026-11-08", "Credit note", "carlsberg", "CB-CR-1942", "Needs review", ["moretti"]],
  ["2026-11-08", "2026-11-08", "Delivery note", "carlsberg", "CB-44182", "Approved", ["moretti", "coke"]],
  ["2026-11-08", "2026-11-07", "Invoice", "matthew-clark", "MC-17042", "Approved", ["hendricks", "rioja"]],
  ["2026-11-07", "2026-11-07", "Delivery note", "brakes", "BR-97213", "Approved", ["chips"]],
  ["2026-11-07", "2026-11-06", "Credit note", "booker", "BK-CR-0831", "Needs review", ["crisps"]],
  ["2026-11-06", "2026-11-06", "Invoice", "matthew-clark", "MC-16984", "Disputed", ["smirnoff", "white-wine"]],
  ["2026-11-06", "2026-11-06", "Delivery note", "greene-king", "GK-88145", "Approved", ["aspall", "guinness"]],
  ["2026-11-05", "2026-11-05", "Delivery note", "booker", "BK-73428", "Needs review", ["coke", "unmatched"]],
  ["2026-11-04", "2026-11-04", "Invoice", "paynes", "PD-38041", "Approved", ["milk"]],
  ["2026-11-03", "2026-11-03", "Delivery note", "matthew-clark", "MC-16802", "Approved", ["rioja", "hendricks"]],
  ["2026-11-02", "2026-11-02", "Delivery note", "carlsberg", "CB-43820", "Uploaded", ["tonic", "coke"]],
  ["2026-10-31", "2026-10-31", "Invoice", "brakes", "BR-96512", "Approved", ["chips"]],
  ["2026-10-29", "2026-10-29", "Credit note", "greene-king", "GK-CR-1711", "Approved", ["landlord"]],
  ["2026-10-27", "2026-10-27", "Delivery note", "booker", "BK-72911", "Needs review", ["crisps", "napkins"]],
  ["2026-10-24", "2026-10-24", "Invoice", "carlsberg", "CB-43192", "Approved", ["moretti", "tonic"]],
  ["2026-10-21", "2026-10-21", "Delivery note", "greene-king", "GK-87402", "Approved", ["guinness", "aspall"]],
  ["2026-10-18", "2026-10-18", "Invoice", "booker", "BK-72104", "Disputed", ["unmatched", "crisps"]],
  ["2026-10-15", "2026-10-15", "Delivery note", "matthew-clark", "MC-16382", "Approved", ["white-wine", "smirnoff"]],
  ["2026-10-11", "2026-10-11", "Credit note", "carlsberg", "CB-CR-1880", "Approved", ["coke"]],
  ["2026-10-07", "2026-10-07", "Delivery note", "brakes", "BR-94883", "Approved", ["chips"]],
];

const productLookup = new Map(seedProducts.map((product) => [product.id, product]));
const quantities = [2, 3, 1, 4, 2, 1, 3];

export const seedDocuments: CellarDocument[] = documentSeeds.map(([date, deliveryDate, type, supplierId, number, status, productIds], index) => {
  const siteId = ["leeds", "york", "harrogate"][index % 3];
  const lines = productIds.map((productId, lineIndex): DocumentLine => {
    const product = productLookup.get(productId);
    const quantity = quantities[(index + lineIndex) % quantities.length];
    const unitCost = product
      ? productId === "moretti" && date < "2026-10-26"
        ? product.cost / 1.068
        : product.cost
      : 19.8;
    return {
      id: `${number}-${lineIndex + 1}`,
      description: product?.name ?? "Seasonal tonic syrup",
      productId: product?.id ?? null,
      pack: product?.pack ?? "6 × 70cl",
      quantity,
      unitCost,
      lineTotal: quantity * unitCost,
      credit: type === "Credit note",
    };
  });
  const subtotal = Number(lines.reduce((sum, line) => sum + line.lineTotal, 0).toFixed(2));
  const vat = Number((subtotal * 0.2).toFixed(2));
  return {
    id: `doc-${index + 1}`,
    date,
    deliveryDate,
    type,
    supplierId,
    number,
    siteId,
    uploadedBy: people[(index + 3) % people.length],
    status,
    lines,
    subtotal,
    vat,
    total: Number((subtotal + vat).toFixed(2)),
    comments: index === 7 ? ["Price differs from the last invoice — please confirm with supplier."] : [],
    auditTrail: status === "Approved" ? [{
      action: "Approved and posted to stock",
      actor: people[(index + 6) % people.length],
      timestamp: (() => {
        const approvedAt = new Date(`${date}T12:00:00.000Z`);
        approvedAt.setUTCDate(approvedAt.getUTCDate() + (index % 3) + 1);
        return approvedAt.toISOString();
      })(),
    }] : [],
  };
});

export const seedUsers: TeamMember[] = [
  { id: "u1", name: "Helen Ward", email: "helen@copperkettle.co.uk", role: "Group Admin", sites: ["leeds", "york", "harrogate"], lastActive: "Just now", status: "Active" },
  { id: "u2", name: "Sam Carter", email: "sam@copperkettle.co.uk", role: "Area Manager", sites: ["leeds", "york"], lastActive: "Today, 09:42", status: "Active" },
  { id: "u3", name: "Tom Fletcher", email: "tom@copperkettle.co.uk", role: "Site Manager", sites: ["york"], lastActive: "Today, 08:16", status: "Active" },
  { id: "u4", name: "Aisha Patel", email: "aisha@copperkettle.co.uk", role: "Site Manager", sites: ["harrogate"], lastActive: "Yesterday", status: "Active" },
  { id: "u5", name: "Jess Morgan", email: "jess@copperkettle.co.uk", role: "Stock Taker", sites: ["leeds", "york"], lastActive: "Today, 10:03", status: "Active" },
  { id: "u6", name: "Oliver Reed", email: "oliver@copperkettle.co.uk", role: "Stock Taker", sites: ["harrogate"], lastActive: "Monday", status: "Active" },
  { id: "u7", name: "Mia Thompson", email: "mia@copperkettle.co.uk", role: "Bar Supervisor", sites: ["leeds"], lastActive: "Today, 11:28", status: "Active" },
  { id: "u8", name: "Jack Ellis", email: "jack@copperkettle.co.uk", role: "Bar Supervisor", sites: ["york"], lastActive: "Today, 09:05", status: "Active" },
  { id: "u9", name: "Ruby Shaw", email: "ruby@copperkettle.co.uk", role: "Bar Supervisor", sites: ["harrogate"], lastActive: "Yesterday", status: "Active" },
  { id: "u10", name: "Noah Bennett", email: "noah@copperkettle.co.uk", role: "Bar Supervisor", sites: ["leeds"], lastActive: "Tuesday", status: "Active" },
  { id: "u11", name: "Amira Khan", email: "amira@copperkettle.co.uk", role: "Bar Supervisor", sites: ["york"], lastActive: "Monday", status: "Invited" },
  { id: "u12", name: "Luca Brown", email: "luca@copperkettle.co.uk", role: "Bar Supervisor", sites: ["harrogate"], lastActive: "Friday", status: "Active" },
];

export const seedCounts: StockCount[] = [
  { id: "count-1", date: "2026-11-02", siteId: "leeds", takenBy: "Jess Morgan", type: "Full", status: "Complete", quantities: { moretti: 10, guinness: 7, landlord: 5, aspall: 4, coke: 13, tonic: 6, smirnoff: 4, hendricks: 7, rioja: 5, "white-wine": 15, crisps: 4, milk: 3, chips: 6, napkins: 3 }, expected: { moretti: 11, guinness: 8, landlord: 6, aspall: 4, coke: 12, tonic: 5, smirnoff: 5, hendricks: 7, rioja: 4, "white-wine": 14, crisps: 3, milk: 4, chips: 6, napkins: 2 } },
];

export function createEmptyState(): CellarState {
  return {
    sites: [],
    suppliers: [],
    documents: [],
    products: [],
    cocktailRecipes: [],
    counts: [],
    transfers: [],
    weeklySales: [],
    users: [],
    threshold: 5,
    demoMetricsVersion: 2,
  };
}

export function createInitialState(): CellarState {
  const seededProducts = seedProducts.map((product) => ({
    ...product,
    stock: { ...product.stock },
    opening: { ...product.opening },
  }));
  const seededSites = sites.map((site) => ({
    ...site,
    draughtLines: getDefaultDraughtLines(site.id, seededProducts),
  }));
  const seededDocuments = seedDocuments.map((document) => ({
    ...document,
    lines: document.lines.map((line) => ({ ...line })),
    comments: [...document.comments],
    auditTrail: document.auditTrail?.map((entry) => ({ ...entry })),
  }));
  return {
    sites: seededSites,
    suppliers: suppliers.map((supplier) => ({ ...supplier, sites: [...supplier.sites], categories: [...supplier.categories] })),
    documents: seededDocuments,
    products: seededProducts,
    cocktailRecipes: [],
    counts: seedCounts,
    transfers: [],
    weeklySales: seedWeeklyProductSales(seededProducts, sites, seededDocuments),
    demoMetricsVersion: 2,
    users: seedUsers,
    threshold: 5,
  };
}

export function upgradeDemoMetrics(state: CellarState): CellarState {
  if ((state.demoMetricsVersion ?? 0) >= 2) {
    return { ...state, cocktailRecipes: Array.isArray(state.cocktailRecipes) ? state.cocktailRecipes : [] };
  }

  const legacyCosts: Record<string, number> = {
    moretti: 112.8,
    guinness: 148.5,
    landlord: 112.4,
    aspall: 98.75,
    coke: 18.2,
    tonic: 21.6,
    smirnoff: 86.4,
    hendricks: 28.95,
    rioja: 47.4,
    "white-wine": 6.9,
    crisps: 25.2,
    milk: 15.6,
    chips: 28.8,
    napkins: 12.5,
  };
  const products = state.products.map((product) => {
    const legacyCost = legacyCosts[product.id];
    const currentSeed = seedProducts.find((seed) => seed.id === product.id);
    return currentSeed && legacyCost !== undefined && product.cost === legacyCost
      ? { ...product, cost: currentSeed.cost }
      : product;
  });
  const savedSales = Array.isArray(state.weeklySales) ? state.weeklySales : [];
  const squareSales = new Map(savedSales
    .filter((row) => row.salesSource === "square-csv")
    .map((row) => [`${row.weekStart}:${row.siteId}:${row.productId}`, row]));
  const sitesForSales = Array.isArray(state.sites) ? state.sites : sites;
  const documentsForSales = Array.isArray(state.documents) ? state.documents : [];
  const refreshedSales = seedWeeklyProductSales(products, sitesForSales, documentsForSales)
    .map((row) => squareSales.get(`${row.weekStart}:${row.siteId}:${row.productId}`) ?? row);

  return {
    ...state,
    products,
    cocktailRecipes: Array.isArray(state.cocktailRecipes) ? state.cocktailRecipes : [],
    weeklySales: refreshedSales,
    demoMetricsVersion: 2,
  };
}

export function getDefaultDraughtLines(siteId: string, products: Product[]): SiteDraughtLine[] {
  return products
    .filter((product) => product.category === "Draught" && (product.stock[siteId] ?? 0) > 0)
    .map((product) => ({ productId: product.id, cleaningPints: 3 }));
}

export function can(role: Role, action: PermissionAction, overrides?: RolePermissionOverrides): boolean {
  if (role === "Group Admin") return true;
  // Team administration cannot be delegated through workspace permissions.
  if (action === "manage-users") return false;
  const override = overrides?.[role]?.[action];
  if (typeof override === "boolean") return override;
  if (action === "record-cleaning" || action === "record-recipes") return role !== "Bar Staff" && can(role, "record-wastage", overrides);
  if (role === "Bar Staff") return action === "record-wastage";
  if (role === "Bar Supervisor" && action === "view-team") return false;
  if (action === "manage-products") return role === "Site Manager" && can(role, "edit", overrides);
  if (action === "record-wastage") return role !== "Stock Taker";
  if (role === "Area Manager") return ["approve", "transfer-stock", "view-prices", "view-sites", "view-team"].includes(action);
  if (role === "Site Manager") return ["approve", "upload-any", "upload-delivery", "edit", "stock-take", "transfer-stock", "view-prices", "view-sites", "view-team"].includes(action);
  if (role === "Stock Taker") return ["stock-take", "view-prices", "view-sites", "view-team"].includes(action);
  return ["upload-delivery"].includes(action);
}
