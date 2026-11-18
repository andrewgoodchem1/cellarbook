"use client"

import * as React from "react"
import { Select as SelectPrimitive } from "@base-ui/react/select"

import { cn } from "@/lib/utils"
import { ChevronDownIcon, CheckIcon, ChevronUpIcon, SearchIcon } from "lucide-react"

type SelectLabelRegistrar = (value: string | number, label: string) => void

const SelectSearchContext = React.createContext({ query: "", setQuery: (_query: string) => {} })

function matchesOption(label: string, query: string): boolean {
  const normalise = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase().trim()
  const words = normalise(query).split(/\s+/).filter(Boolean)
  const text = normalise(label)
  return words.every((word) => text.includes(word))
}

const SelectLabelContext = React.createContext<SelectLabelRegistrar | null>(null)

function getSelectItemLabel(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (Array.isArray(node)) return node.map(getSelectItemLabel).join("")
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return getSelectItemLabel(node.props.children)
  }
  return ""
}

function getSelectItemLabels(node: React.ReactNode, labels: Record<string, React.ReactNode> = {}) {
  React.Children.forEach(node, (child) => {
    if (!React.isValidElement<{ value?: string | number; label?: string; children?: React.ReactNode }>(child)) return
    if (child.type === SelectItem && (typeof child.props.value === "string" || typeof child.props.value === "number")) {
      const label = child.props.label ?? getSelectItemLabel(child.props.children)
      if (label) labels[String(child.props.value)] = label
      return
    }
    getSelectItemLabels(child.props.children, labels)
  })
  return labels
}

function Select<Value, Multiple extends boolean | undefined = false>(
  props: SelectPrimitive.Root.Props<Value, Multiple>
) {
  const [query, setQuery] = React.useState("")
  const [labels, setLabels] = React.useState<Record<string, React.ReactNode>>({})
  const registerLabel = React.useCallback<SelectLabelRegistrar>((value, label) => {
    const key = String(value)
    setLabels((current) => current[key] === label ? current : { ...current, [key]: label })
  }, [])
  const itemLabels = React.useMemo(
    () => ({ ...labels, ...getSelectItemLabels(props.children) }),
    [labels, props.children]
  )

  return (
    <SelectSearchContext.Provider value={{ query, setQuery }}>
      <SelectLabelContext.Provider value={registerLabel}>
        <SelectPrimitive.Root {...props} items={props.items ?? itemLabels} onOpenChange={(open, details) => {
          setQuery("")
          props.onOpenChange?.(open, details)
        }} />
      </SelectLabelContext.Provider>
    </SelectSearchContext.Provider>
  )
}

function SelectGroup({ className, ...props }: SelectPrimitive.Group.Props) {
  return (
    <SelectPrimitive.Group
      data-slot="select-group"
      className={cn("scroll-my-1 p-1 not-has-[[data-search-match=true]]:hidden", className)}
      {...props}
    />
  )
}

function SelectValue({ className, ...props }: SelectPrimitive.Value.Props) {
  return (
    <SelectPrimitive.Value
      data-slot="select-value"
      className={cn("flex flex-1 text-left", className)}
      {...props}
    />
  )
}

function SelectTrigger({
  className,
  size = "default",
  children,
  ...props
}: SelectPrimitive.Trigger.Props & {
  size?: "sm" | "default"
}) {
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      data-size={size}
      className={cn(
        "flex w-fit items-center justify-between gap-1.5 rounded-lg border border-input bg-transparent py-2 pr-2 pl-2.5 text-sm whitespace-nowrap transition-colors outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 data-placeholder:text-muted-foreground data-[size=default]:h-8 data-[size=sm]:h-7 data-[size=sm]:rounded-[min(var(--radius-md),10px)] *:data-[slot=select-value]:line-clamp-1 *:data-[slot=select-value]:flex *:data-[slot=select-value]:items-center *:data-[slot=select-value]:gap-1.5 dark:bg-input/30 dark:hover:bg-input/50 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon
        render={
          <ChevronDownIcon className="pointer-events-none size-4 text-muted-foreground" />
        }
      />
    </SelectPrimitive.Trigger>
  )
}

function SelectContent({
  className,
  children,
  side = "bottom",
  sideOffset = 4,
  align = "center",
  alignOffset = 0,
  alignItemWithTrigger = false,
  ...props
}: SelectPrimitive.Popup.Props &
  Pick<
    SelectPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset" | "alignItemWithTrigger"
  >) {
  const { query, setQuery } = React.useContext(SelectSearchContext)
  const listRef = React.useRef<HTMLDivElement>(null)
  const searchListId = React.useId()

  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Positioner
        side={side}
        sideOffset={sideOffset}
        align={align}
        alignOffset={alignOffset}
        alignItemWithTrigger={alignItemWithTrigger}
        className="isolate z-50"
      >
        <SelectPrimitive.Popup
          data-slot="select-content"
          data-align-trigger={alignItemWithTrigger}
          className={cn("relative isolate z-50 max-h-[min(24rem,var(--available-height,calc(100dvh-2rem)))] w-(--anchor-width) min-w-36 origin-(--transform-origin) overflow-x-hidden overflow-y-auto overscroll-contain touch-pan-y rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 data-[align-trigger=true]:animate-none data-[side=bottom]:slide-in-from-top-2 data-[side=inline-end]:slide-in-from-left-2 data-[side=inline-start]:slide-in-from-right-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95", className )}
          {...props}
        >
          <div className="sticky top-0 z-10 border-b border-border bg-popover p-2">
            <div className="relative">
              <SearchIcon size={14} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-muted-foreground" />
              <input type="search" aria-label="Search dropdown options" aria-controls={searchListId} placeholder="Search options…" value={query}
                onChange={(event) => { setQuery(event.target.value); const popup = event.currentTarget.closest<HTMLElement>('[data-slot="select-content"]'); if (popup) popup.scrollTop = 0 }}
                onKeyDown={(event) => {
                  if (event.key === "Escape" || event.key === "Tab") return
                  event.stopPropagation()
                  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                    event.preventDefault()
                    const options = listRef.current?.querySelectorAll<HTMLElement>('[data-slot="select-item"]:not([hidden]):not([data-disabled])')
                    const option = event.key === "ArrowDown" ? options?.[0] : options?.[options.length - 1]
                    option?.focus()
                  } else if (event.key === "Enter") event.preventDefault()
                }}
                className="h-9 w-full min-w-0 rounded-md border border-input bg-background pr-2 pl-7 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring" />
            </div>
          </div>
          <div className="group/select-results">
            <SelectScrollUpButton />
            <SelectPrimitive.List ref={listRef} id={searchListId} aria-label="Dropdown options">{children}</SelectPrimitive.List>
            <SelectScrollDownButton />
            <p role="status" className="px-3 py-4 text-sm text-muted-foreground group-has-[[data-search-match=true]]/select-results:hidden">No matching options. Clear the search to see the list.</p>
          </div>
        </SelectPrimitive.Popup>
      </SelectPrimitive.Positioner>
    </SelectPrimitive.Portal>
  )
}

function SelectLabel({
  className,
  ...props
}: SelectPrimitive.GroupLabel.Props) {
  return (
    <SelectPrimitive.GroupLabel
      data-slot="select-label"
      className={cn("px-1.5 py-1 text-xs text-muted-foreground", className)}
      {...props}
    />
  )
}

function SelectItem({
  className,
  children,
  value,
  label,
  ...props
}: SelectPrimitive.Item.Props) {
  const registerLabel = React.useContext(SelectLabelContext)
  const { query } = React.useContext(SelectSearchContext)
  const itemLabel = label ?? getSelectItemLabel(children)

  React.useEffect(() => {
    if (registerLabel && (typeof value === "string" || typeof value === "number") && itemLabel) {
      registerLabel(value, itemLabel)
    }
  }, [registerLabel, value, itemLabel])

  const matches = matchesOption(itemLabel, query)

  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      data-search-match={matches}
      value={value}
      label={itemLabel || label}
      className={cn(
        "relative flex w-full [&[hidden]]:hidden cursor-default items-center gap-1.5 rounded-md py-1 pr-8 pl-1.5 text-sm outline-hidden select-none focus:bg-accent focus:text-accent-foreground not-data-[variant=destructive]:focus:**:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 *:[span]:last:flex *:[span]:last:items-center *:[span]:last:gap-2",
        className
      )}
      {...props}
      hidden={!matches || props.hidden}
      disabled={!matches || props.disabled}
    >
      <SelectPrimitive.ItemText className="min-w-0 flex-1 whitespace-normal break-words">
        {children}
      </SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator
        render={
          <span className="pointer-events-none absolute right-2 flex size-4 items-center justify-center" />
        }
      >
        <CheckIcon className="pointer-events-none" />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  )
}

function SelectSeparator({
  className,
  ...props
}: SelectPrimitive.Separator.Props) {
  return (
    <SelectPrimitive.Separator
      data-slot="select-separator"
      className={cn("pointer-events-none -mx-1 my-1 h-px bg-border", className)}
      {...props}
    />
  )
}

function SelectScrollUpButton({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollUpArrow>) {
  return (
    <SelectPrimitive.ScrollUpArrow
      data-slot="select-scroll-up-button"
      className={cn(
        "top-0 z-10 flex w-full cursor-default items-center justify-center bg-popover py-1 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    >
      <ChevronUpIcon
      />
    </SelectPrimitive.ScrollUpArrow>
  )
}

function SelectScrollDownButton({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollDownArrow>) {
  return (
    <SelectPrimitive.ScrollDownArrow
      data-slot="select-scroll-down-button"
      className={cn(
        "bottom-0 z-10 flex w-full cursor-default items-center justify-center bg-popover py-1 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    >
      <ChevronDownIcon
      />
    </SelectPrimitive.ScrollDownArrow>
  )
}

export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
}
