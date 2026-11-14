import { productLabel, type Product, type Supplier } from "@/lib/cellar-data";
import { productSections } from "@/lib/cellar-draught-types";
import { supplierName } from "@/lib/cellar-utils";

/** Display order only: never add products to an existing count or merge size IDs. */
export function countSupplierSections(products: Product[], suppliers: Supplier[]) {
  const supplierIds = [...new Set(products.map((product) => product.supplierId))];
  supplierIds.sort((a, b) => supplierName(a, suppliers).localeCompare(supplierName(b, suppliers), "en-GB") || a.localeCompare(b));
  return supplierIds.map((id) => ({
    id,
    label: supplierName(id, suppliers),
    categories: productSections(products.filter((product) => product.supplierId === id)).map((section) => ({
      ...section,
      products: [...section.products].sort((a, b) => productLabel(a).localeCompare(productLabel(b), "en-GB") || a.pack.localeCompare(b.pack, "en-GB", { numeric: true }) || a.id.localeCompare(b.id)),
    })),
  }));
}
