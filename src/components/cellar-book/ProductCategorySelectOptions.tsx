import { productSections } from "@/lib/cellar-draught-types";
import type { ReactNode } from "react";
import { SelectGroup, SelectItem, SelectLabel } from "@/components/ui/select";
import { productLabel, type Product } from "@/lib/cellar-data";

interface ProductCategorySelectOptionsProps {
  products: Product[];
  formatOption?: (product: Product) => ReactNode;
}

export function getProductCategorySelectItems(
  products: Product[],
  formatOption: (product: Product) => ReactNode = (product) => `${productLabel(product)} · ${product.pack}`,
) {
  return Object.fromEntries(products.map((product) => [product.id, formatOption(product)]));
}

export default function ProductCategorySelectOptions({
  products,
  formatOption = (product) => `${productLabel(product)} · ${product.pack}`,
}: ProductCategorySelectOptionsProps) {
  return productSections(products).flatMap(({ label: category, products: sectionProducts }) => {
    const productsInCategory = [...sectionProducts]
      .sort((left, right) => productLabel(left).localeCompare(productLabel(right), "en-GB"));

    if (!productsInCategory.length) return [];

    return [
      <SelectGroup key={category}>
        <SelectLabel className="font-semibold">{category}</SelectLabel>
        {productsInCategory.map((product) => (
          <SelectItem key={product.id} value={product.id}>
            {formatOption(product)}
          </SelectItem>
        ))}
      </SelectGroup>,
    ];
  });
}
