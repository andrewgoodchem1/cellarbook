import type { ReactNode } from "react";
import { SelectGroup, SelectItem, SelectLabel } from "@/components/ui/select";
import { productLabel, stockCategories, type Product } from "@/lib/cellar-data";

interface ProductCategorySelectOptionsProps {
  products: Product[];
  formatOption?: (product: Product) => ReactNode;
}

export function getProductCategorySelectItems(
  products: Product[],
  formatOption: (product: Product) => ReactNode = (product) => product.category === "Draught" ? productLabel(product) : `${productLabel(product)} · ${product.pack}`,
) {
  return Object.fromEntries(products.map((product) => [product.id, formatOption(product)]));
}

export default function ProductCategorySelectOptions({
  products,
  formatOption = (product) => product.category === "Draught" ? productLabel(product) : `${productLabel(product)} · ${product.pack}`,
}: ProductCategorySelectOptionsProps) {
  return stockCategories.flatMap((category) => {
    const productsInCategory = products
      .filter((product) => product.category === category)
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
