import {
  CalendarRange,
  ChevronDown,
  Search as SearchIcon,
  SlidersHorizontal,
  Table2,
  X,
} from "lucide-react";
import { useEffect, useId, useState } from "react";
import { activeCount, NO_FILTERS, type Filters, type When } from "@/lib/events";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetTrigger } from "./ui/sheet";

export type View = "timeline" | "table";

/** Values with how many events each has, most common first. */
export interface Options {
  categories: [string, number][];
  cities: [string, number][];
  venues: [string, number][];
  hasNew: boolean;
}

const WHENS: When[] = ["all", "week", "weekend", "month"];

function Check({
  checked,
  onChange,
  children,
  count,
}: {
  checked: boolean;
  onChange: (on: boolean) => void;
  children: string;
  count?: number;
}) {
  return (
    <label className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-muted pointer-coarse:py-2.5">
      <Checkbox checked={checked} onCheckedChange={(on) => onChange(on)} />
      <span className="flex-1">{children}</span>
      {count !== undefined && <span className="data text-muted-foreground">{count}</span>}
    </label>
  );
}

function CheckList({
  options,
  chosen,
  onChange,
  nameOf = (name) => name,
}: {
  nameOf?: ((name: string) => string) | undefined;
  options: [string, number][];
  chosen: string[];
  onChange: (chosen: string[]) => void;
}) {
  return options.map(([name, count]) => (
    <Check
      key={name}
      checked={chosen.includes(name)}
      count={count}
      onChange={(on) => onChange(on ? [...chosen, name] : chosen.filter((c) => c !== name))}
    >
      {nameOf(name)}
    </Check>
  ));
}

function FilterMenu({
  label,
  ...list
}: {
  label: string;
  nameOf?: ((name: string) => string) | undefined;
  options: [string, number][];
  chosen: string[];
  onChange: (chosen: string[]) => void;
}) {
  const { t } = useI18n();
  const { chosen } = list;
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button variant="outline" className={cn("bg-card", chosen.length && "border-primary")} />
        }
      >
        {label}
        {chosen.length > 0 && <span className="data">({chosen.length})</span>}
        <ChevronDown className="text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent
        aria-label={label}
        align="start"
        className="max-h-[60vh] w-64 gap-0 overflow-y-auto p-1.5 text-[15px]"
      >
        <CheckList {...list} />
        {chosen.length > 0 && (
          <Button variant="ghost" size="sm" className="mt-1" onClick={() => list.onChange([])}>
            {t.clear}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

function PeriodList({ value, onChange }: { value: When; onChange: (when: When) => void }) {
  const { t } = useI18n();
  const name = useId();
  return WHENS.map((when) => (
    <label
      key={when}
      className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-muted pointer-coarse:py-2.5"
    >
      <input
        type="radio"
        name={name}
        checked={value === when}
        onChange={() => onChange(when)}
        className="size-4"
      />
      {t.when[when]}
    </label>
  ));
}

function ViewSwitch({ view, onChange }: { view: View; onChange: (view: View) => void }) {
  const { t } = useI18n();
  const name = useId();
  return (
    <fieldset className="flex rounded-md border border-input bg-card p-0.5">
      <legend className="sr-only">{t.view}</legend>
      {(
        [
          ["timeline", t.timeline, CalendarRange],
          ["table", t.table, Table2],
        ] as const
      ).map(([value, label, Icon]) => (
        <label
          key={value}
          title={label}
          className="flex h-[30px] cursor-pointer items-center gap-1.5 rounded-sm px-2.5 text-sm font-medium text-muted-foreground has-checked:bg-foreground has-checked:text-background has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-primary"
        >
          <input
            type="radio"
            name={name}
            value={value}
            checked={view === value}
            onChange={() => onChange(value)}
            className="sr-only"
          />
          <Icon className="size-4" aria-hidden />
          <span className="max-lg:sr-only">{label}</span>
        </label>
      ))}
    </fieldset>
  );
}

function SearchBox({ value, onChange }: { value: string; onChange: (q: string) => void }) {
  const { t } = useI18n();
  const [text, setText] = useState(value);
  // What was typed comes back as `value` a moment later. Only a change from elsewhere, such as
  // "Clear", replaces the text: more may have been typed meanwhile.
  const [seen, setSeen] = useState(value);
  const [sent, setSent] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (value !== sent) {
      setSent(value);
      setText(value);
    }
  }
  useEffect(() => {
    if (text === value) return;
    const timer = setTimeout(() => {
      setSent(text);
      onChange(text);
    }, 200);
    return () => clearTimeout(timer);
  });
  return (
    <div className="relative min-w-36 flex-1 md:w-48 md:flex-none">
      <SearchIcon
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        type="search"
        aria-label={t.searchLabel}
        placeholder={t.search}
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="bg-card pl-8"
      />
    </div>
  );
}

export function FilterBar({
  filters,
  options,
  count,
  view,
  onChange,
  onView,
}: {
  filters: Filters;
  options: Options;
  count: number;
  view: View;
  onChange: (filters: Filters) => void;
  onView: (view: View) => void;
}) {
  const { t, category } = useI18n();
  const set = (change: Partial<Filters>) => onChange({ ...filters, ...change });
  const active = activeCount(filters);
  const shownOnly = [filters.hideSoldOut, filters.onlyNew, filters.onlyKnown].filter(
    Boolean,
  ).length;
  const result = t.events(count);
  const lists = [
    [t.category, "categories"],
    [t.city, "cities"],
    [t.venue, "venues"],
  ] as const;
  const switches = (
    <>
      <Check checked={filters.hideSoldOut} onChange={(hideSoldOut) => set({ hideSoldOut })}>
        {t.hideSoldOut}
      </Check>
      {(options.hasNew || filters.onlyNew) && (
        <Check checked={filters.onlyNew} onChange={(onlyNew) => set({ onlyNew })}>
          {t.onlyNew}
        </Check>
      )}
      <Check checked={filters.onlyKnown} onChange={(onlyKnown) => set({ onlyKnown })}>
        {t.onlyKnown}
      </Check>
    </>
  );

  return (
    <div role="search" aria-label={t.filter} className="flex flex-wrap items-center gap-2 py-2">
      <SearchBox value={filters.q} onChange={(q) => set({ q })} />

      <div className="contents max-md:hidden">
        {lists.map(([label, key]) => (
          <FilterMenu
            key={key}
            label={label}
            nameOf={key === "categories" ? category : undefined}
            options={options[key]}
            chosen={filters[key]}
            onChange={(chosen) => set({ [key]: chosen })}
          />
        ))}
        <Popover>
          <PopoverTrigger
            render={
              <Button
                variant="outline"
                className={cn("bg-card", filters.when !== "all" && "border-primary")}
              />
            }
          >
            {t.when[filters.when]}
            <ChevronDown className="text-muted-foreground" />
          </PopoverTrigger>
          <PopoverContent
            aria-label={t.period}
            align="start"
            className="w-56 gap-0 p-1.5 text-[15px]"
          >
            <PeriodList value={filters.when} onChange={(when) => set({ when })} />
          </PopoverContent>
        </Popover>
        <Popover>
          <PopoverTrigger
            render={
              <Button
                variant="outline"
                className={cn("bg-card", shownOnly > 0 && "border-primary")}
              />
            }
          >
            {t.show}
            {shownOnly > 0 && <span className="data">({shownOnly})</span>}
            <ChevronDown className="text-muted-foreground" />
          </PopoverTrigger>
          <PopoverContent
            aria-label={t.show}
            align="start"
            className="w-52 gap-0 p-1.5 text-[15px]"
          >
            {switches}
          </PopoverContent>
        </Popover>
      </div>

      <Sheet>
        <SheetTrigger render={<Button variant="outline" className="bg-card md:hidden" />}>
          <SlidersHorizontal />
          {t.filters}
          {active > 0 && <span className="data">({active})</span>}
        </SheetTrigger>
        <SheetContent
          side="bottom"
          closeLabel={t.close}
          className="max-h-[85dvh] gap-0 rounded-t-lg text-[15px]"
        >
          <SheetTitle className="px-4 pt-4 pb-2 text-lg font-bold">{t.filters}</SheetTitle>
          <div className="grid gap-4 overflow-y-auto px-2 pb-4">
            <fieldset>
              <legend className="px-2 pb-1 font-semibold">{t.period}</legend>
              <PeriodList value={filters.when} onChange={(when) => set({ when })} />
            </fieldset>
            {lists.map(([label, key]) => (
              <fieldset key={key}>
                <legend className="px-2 pb-1 font-semibold">{label}</legend>
                <CheckList
                  nameOf={key === "categories" ? category : undefined}
                  options={options[key]}
                  chosen={filters[key]}
                  onChange={(chosen) => set({ [key]: chosen })}
                />
              </fieldset>
            ))}
            <fieldset>
              <legend className="px-2 pb-1 font-semibold">{t.show}</legend>
              {switches}
            </fieldset>
          </div>
          <div className="border-t p-4">
            <SheetClose render={<Button className="h-11 w-full text-base" />}>
              {t.see(result)}
            </SheetClose>
          </div>
        </SheetContent>
      </Sheet>

      <Button
        variant="ghost"
        onClick={() => onChange(NO_FILTERS)}
        className={cn("px-2", !active && !filters.q && "invisible max-md:hidden")}
      >
        <X />
        <span className="max-md:sr-only">{t.clear}</span>
      </Button>

      <div className="flex items-center gap-3 max-md:w-full max-md:justify-between md:ml-auto">
        <p className="data text-[15px] text-muted-foreground" aria-live="polite">
          {result}
        </p>
        <ViewSwitch view={view} onChange={onView} />
      </div>
    </div>
  );
}
