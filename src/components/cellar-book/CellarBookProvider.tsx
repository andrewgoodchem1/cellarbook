"use client";

import { createContext, useContext, useEffect, useMemo, useState } from "react";
import {
  can,
  createInitialState,
  roles,
  type CellarDocument,
  type CellarState,
  type DocumentLine,
  type DocumentStatus,
  type DocumentType,
  type Product,
  type Role,
  type StockCount,
  type TeamMember,
} from "@/lib/cellar-data";

const STORAGE_KEY = "cellarbook-demo-v1";
const DEFAULT_SITE = "group";

interface CellarBookContextValue {
  data: CellarState;
  role: Role;
  siteId: string;
  ready: boolean;
  canDo: (action: Parameters<typeof can>[1]) => boolean;
  setRole: (role: Role) => void;
  setSiteId: (siteId: string) => void;
  approveDocument: (id: string) => void;
  setDocumentStatus: (id: string, status: DocumentStatus) => void;
  updateDocument: (document: CellarDocument) => void;
  addDocument: (input: { type: DocumentType; supplierId: string; siteId: string; number: string; lines: DocumentLine[]; date: string }) => string;
  addComment: (id: string, comment: string) => void;
  deleteDocument: (id: string) => void;
  addCount: (count: StockCount) => void;
  updateCount: (count: StockCount) => void;
  completeCount: (count: StockCount) => void;
  addProduct: (product: Product) => void;
  updateProduct: (product: Product) => void;
  inviteUser: (user: TeamMember) => void;
  updateUserRole: (id: string, role: Role) => void;
  setThreshold: (threshold: number) => void;
  resetDemo: () => void;
}

const CellarBookContext = createContext<CellarBookContextValue | null>(null);

export function CellarBookProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<CellarState>(createInitialState);
  const [role, setRoleState] = useState<Role>(roles[0]);
  const [siteId, setSiteState] = useState(DEFAULT_SITE);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<{ data: CellarState; role: Role; siteId: string }>;
        if (parsed.data?.documents && parsed.data.products) setData(parsed.data);
        if (parsed.role && roles.includes(parsed.role)) setRoleState(parsed.role);
        if (parsed.siteId) setSiteState(parsed.siteId);
      }
    } catch {
      window.localStorage.removeItem(STORAGE_KEY);
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ data, role, siteId }));
  }, [data, role, siteId, ready]);

  const setRole = (nextRole: Role) => {
    setRoleState(nextRole);
    if (nextRole === "Site Manager") setSiteState("york");
    else if (nextRole === "Bar Supervisor") setSiteState("leeds");
    else if (nextRole === "Area Manager" || nextRole === "Stock Taker") setSiteState("leeds");
  };

  const setSiteId = (nextSiteId: string) => setSiteState(nextSiteId);

  const approveDocument = (id: string) => {
    setData((current) => {
      const target = current.documents.find((document) => document.id === id);
      if (!target || target.status === "Approved") return current;
      const documents = current.documents.map((document) => document.id === id ? { ...document, status: "Approved" as const } : document);
      const products = current.products.map((product) => {
        if (product.stock[target.siteId] === undefined) return product;
        const matchedLines = target.lines.filter((line) => line.productId === product.id);
        if (!matchedLines.length) return product;
        const movement = matchedLines.reduce((sum, line) => {
          if (line.credit || target.type === "Credit note") return sum - line.quantity;
          return target.type === "Delivery note" ? sum + line.quantity : sum;
        }, 0);
        if (movement === 0) return product;
        return { ...product, stock: { ...product.stock, [target.siteId]: Math.max(0, product.stock[target.siteId] + movement) } };
      });
      return { ...current, documents, products };
    });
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
    setData((current) => ({ ...current, documents: current.documents.filter((document) => document.id !== id) }));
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
  const addProduct = (product: Product) => setData((current) => ({ ...current, products: [...current.products, product] }));
  const updateProduct = (product: Product) => setData((current) => ({ ...current, products: current.products.map((item) => item.id === product.id ? product : item) }));
  const inviteUser = (user: TeamMember) => setData((current) => ({ ...current, users: [...current.users, user] }));
  const updateUserRole = (id: string, nextRole: Role) => setData((current) => ({ ...current, users: current.users.map((user) => user.id === id ? { ...user, role: nextRole } : user) }));
  const setThreshold = (threshold: number) => setData((current) => ({ ...current, threshold }));
  const resetDemo = () => {
    setData(createInitialState());
    setRoleState("Group Admin");
    setSiteState(DEFAULT_SITE);
  };

  const value = useMemo<CellarBookContextValue>(() => ({
    data,
    role,
    siteId,
    ready,
    canDo: (action) => can(role, action),
    setRole,
    setSiteId,
    approveDocument,
    setDocumentStatus,
    updateDocument,
    addDocument,
    addComment,
    deleteDocument,
    addCount,
    updateCount,
    completeCount,
    addProduct,
    updateProduct,
    inviteUser,
    updateUserRole,
    setThreshold,
    resetDemo,
  }), [data, role, siteId, ready]);

  return <CellarBookContext.Provider value={value}>{children}</CellarBookContext.Provider>;
}

export function useCellarBook() {
  const context = useContext(CellarBookContext);
  if (!context) throw new Error("CellarBookProvider is missing.");
  return context;
}
