export type WastageReason = "Spillage" | "Expired" | "Over-pour" | "Breakage" | "Quality" | "Other";

export interface WastageRecord {
  id: string;
  date: string;
  siteId: string;
  productId: string;
  itemName: string;
  quantity: number;
  unit: string;
  reason?: WastageReason;
  /** Frozen full-pour deductions; legacy records have no stock effect. */
  recipeWastage?: { recipeId: string; premixMl: number; pours: number; mixers: Array<{ productId: string; name: string; quantityMl: number; stockQuantity: number; stockUnit: string }>; estimatedCost: number };
  /** Water parts per one syrup part at time of finished-drink wastage entry. */
  postMixWaterParts?: number;
  recordedBy: string;
  notes: string;
}

export interface CleaningRecord {
  id: string;
  date: string;
  time: string;
  siteId: string;
  productId: string;
  lineName: string;
  amountMl?: number;
  method: string;
  cleanedBy: string;
  checkedBy: string;
  nextDueDate: string;
  notes: string;
}

export interface OperationsStore {
  wastage: WastageRecord[];
  cleaning: CleaningRecord[];
}

export const CELLAR_OPERATIONS_STORAGE_KEY = "cellarbook-operations-v1";
export const EMPTY_OPERATIONS_STORE: OperationsStore = { wastage: [], cleaning: [] };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isWastageRecord(value: unknown): value is WastageRecord {
  if (!isObject(value)) return false;
  return typeof value.id === "string"
    && typeof value.date === "string"
    && typeof value.siteId === "string"
    && typeof value.productId === "string"
    && typeof value.itemName === "string"
    && typeof value.quantity === "number"
    && typeof value.unit === "string"
    && (value.reason === undefined || typeof value.reason === "string")
    && typeof value.recordedBy === "string"
    && typeof value.notes === "string";
}

function isCleaningRecord(value: unknown): value is CleaningRecord {
  if (!isObject(value)) return false;
  return typeof value.id === "string"
    && typeof value.date === "string"
    && typeof value.time === "string"
    && typeof value.siteId === "string"
    && typeof value.productId === "string"
    && typeof value.lineName === "string"
    && (value.amountMl === undefined || typeof value.amountMl === "number")
    && typeof value.method === "string"
    && typeof value.cleanedBy === "string"
    && typeof value.checkedBy === "string"
    && typeof value.nextDueDate === "string"
    && typeof value.notes === "string";
}

export function readCellarOperations(): OperationsStore {
  if (typeof window === "undefined") return EMPTY_OPERATIONS_STORE;
  try {
    const saved = window.localStorage.getItem(CELLAR_OPERATIONS_STORAGE_KEY);
    if (!saved) return EMPTY_OPERATIONS_STORE;
    const parsed: unknown = JSON.parse(saved);
    if (!isObject(parsed)) return EMPTY_OPERATIONS_STORE;
    return {
      wastage: Array.isArray(parsed.wastage) ? parsed.wastage.filter(isWastageRecord) : [],
      cleaning: Array.isArray(parsed.cleaning) ? parsed.cleaning.filter(isCleaningRecord) : [],
    };
  } catch {
    return EMPTY_OPERATIONS_STORE;
  }
}
