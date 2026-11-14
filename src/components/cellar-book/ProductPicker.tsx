"use client";

import { useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { productLabel, stockCategories, type Product } from "@/lib/cellar-data";

interface ProductPickerProps {
  products: Product[];
  productId: string | null;
  onSelect: (productId: string | null) => void;
}

export default function ProductPicker({ products, productId, onSelect }: ProductPickerProps) {
  const [open, setOpen] = useState(false);
  const selected = products.find((product) => product.id === productId);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button type="button" variant="outline" aria-label="Match product" aria-expanded={open} className={`h-auto min-h-10 w-full min-w-0 whitespace-normal justify-between gap-2 px-2 text-left text-xs ${selected ? "" : "border-warning/40 text-warning"}`} />}>
        <span className="min-w-0 flex-1 whitespace-normal break-words">{selected ? productLabel(selected) : "Match product"}{selected?.archived ? <span className="text-muted-foreground"> · removed</span> : null}</span><ChevronsUpDown size={13} className="shrink-0 opacity-60" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[max(var(--anchor-width),32rem)] max-w-[min(var(--available-width,calc(100dvw-2rem)),calc(100dvw-2rem))] p-0">
        <Command>
          <CommandInput placeholder="Search products…" aria-label="Search products" />
          <CommandList>
            <CommandEmpty>No catalogue products found.</CommandEmpty>
            <CommandGroup>
              <CommandItem value="unmatched free text" onSelect={() => { onSelect(null); setOpen(false); }}>
                <span className="min-w-0 flex-1 whitespace-normal break-words">Leave unmatched</span>{!productId && <Check size={14} className="shrink-0" />}
              </CommandItem>
            </CommandGroup>
            {stockCategories.map((category) => {
              const categoryProducts = products.filter((product) => product.category === category);
              if (!categoryProducts.length) return null;
              return (
                <CommandGroup key={category} heading={category}>
                  {categoryProducts.map((product) => <CommandItem key={product.id} value={`${productLabel(product)} ${product.pack}`} onSelect={() => { onSelect(product.id); setOpen(false); }}>
                    <span className="min-w-0 flex-1 whitespace-normal break-words">{productLabel(product)}<span className="ml-1 text-muted-foreground">{product.category === "Draught" ? "" : `· ${product.pack}`}{product.archived ? " · removed" : ""}</span></span>{productId === product.id && <Check size={14} className="shrink-0" />}
                  </CommandItem>)}
                </CommandGroup>
              );
            })}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
