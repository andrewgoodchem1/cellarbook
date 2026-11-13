import type { Product } from "@/lib/cellar-data";

export function draughtSizeTemplate(product: Product): Product {
  return {
    ...product,
    id: "",
    pack: "",
    unit: "keg",
    containerMl: undefined,
    bottlesPerCase: undefined,
    cost: 0,
    par: 1,
    parBySite: {},
    stock: Object.fromEntries(Object.keys(product.stock).map((id) => [id, 0])),
    opening: Object.fromEntries(Object.keys(product.opening).map((id) => [id, 0])),
    archived: false,
  };
}

export function hasDraughtSize(products: Product[], candidate: Pick<Product, "name" | "flavour" | "supplierId" | "pack">, exceptId?: string): boolean {
  const normal = (text: string | undefined) => (text ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  return products.some((product) => product.id !== exceptId && product.category === "Draught"
    && product.supplierId === candidate.supplierId
    && normal(product.name) === normal(candidate.name)
    && normal(product.flavour) === normal(candidate.flavour)
    && normal(product.pack) === normal(candidate.pack));
}
