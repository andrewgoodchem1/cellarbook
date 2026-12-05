import { can, type Product, type Role, type RolePermissionOverrides, type Supplier } from "@/lib/cellar-data";

export function canManageProducts(role: Role, overrides?: RolePermissionOverrides): boolean {
  return can(role, "manage-products", overrides) && can(role, "view-prices", overrides);
}

export function canUseProductSupplier(suppliers: Supplier[], supplierId: string, siteIds: string[]): boolean {
  return suppliers.some((supplier) => supplier.id === supplierId && !supplier.archived && supplier.sites.some((id) => siteIds.includes(id)));
}

// Catalogue details are shared. Stock and par overrides remain pub-specific.
export function productDetails(product: Product): Record<string, unknown> {
  return Object.fromEntries(Object.entries(product).filter(([key]) => !["stock", "opening", "parBySite"].includes(key)));
}
