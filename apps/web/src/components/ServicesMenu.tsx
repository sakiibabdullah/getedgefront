"use client";

/**
 * "Other services ▾" in the top bar (owner 2026-12-13, design NetflixTop10.dc.html): a menu button
 * (aria-haspopup, aria-expanded) with one item per service and a muted "More services coming".
 * Keyboard: Enter/Space/ArrowDown open it on the first item, ArrowUp on the last; arrows, Home and
 * End move between items; Esc closes it and returns focus to the button; Tab or a click outside
 * closes it. Free and signed-out visitors see the PRO lock chip and their entries go to /pricing.
 */
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";

import { usePremiumTier } from "@/lib/premium/client";
import { SERVICES, serviceHref } from "@/lib/services";

import { ProPill } from "./billing/ProPill";

export function ServicesMenu({ active = false }: { active?: boolean }) {
  const [open, setOpen] = useState(false);
  const { premium } = usePremiumTier();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const menuId = `services-menu-${id.replace(/:/g, "")}`;
  const items = () => [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
  const focusItem = (i: number) => {
    const all = items();
    all[(i + all.length) % all.length]?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !button.current?.contains(t)) setOpen(false);
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);

  const openAt = (where: "first" | "last") => {
    setOpen(true);
    requestAnimationFrame(() => focusItem(where === "first" ? 0 : -1));
  };

  return (
    <div className="relative">
      <button ref={button} type="button" aria-haspopup="true" aria-expanded={open} aria-controls={menuId} data-testid="services-button"
        onClick={() => (open ? setOpen(false) : openAt("first"))}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); openAt("first"); }
          else if (e.key === "ArrowUp") { e.preventDefault(); openAt("last"); }
          else if (e.key === "Escape") setOpen(false);
        }}
        className={`inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-[8px] px-3 text-sm hover:text-ink ${active || open ? "font-semibold text-ink" : "text-muted"}`}>
        Other services
        <ProPill freeOnly testId="services-pill" />
        <span aria-hidden className="text-[11px]">▾</span>
      </button>
      <div ref={menu} id={menuId} role="menu" aria-label="Other services" hidden={!open} data-testid="services-menu"
        onKeyDown={(e) => {
          const all = items();
          const i = all.indexOf(document.activeElement as HTMLElement);
          if (e.key === "ArrowDown") { e.preventDefault(); focusItem(i + 1); }
          else if (e.key === "ArrowUp") { e.preventDefault(); focusItem(i - 1); }
          else if (e.key === "Home") { e.preventDefault(); focusItem(0); }
          else if (e.key === "End") { e.preventDefault(); focusItem(-1); }
          else if (e.key === "Escape") { e.preventDefault(); setOpen(false); button.current?.focus(); }
          else if (e.key === "Tab") setOpen(false);
        }}
        className="absolute top-11 right-0 z-30 w-[300px] rounded-[12px] border border-border bg-surface p-1.5 shadow-[0_12px_32px_rgba(16,26,28,.14)]">
        {SERVICES.map((s) => (
          <Link key={s.slug} role="menuitem" href={serviceHref(s, premium)} onClick={() => setOpen(false)} data-testid={`service-${s.slug}`}
            className="flex flex-col gap-0.5 rounded-[8px] px-3 py-2.5 text-ink no-underline hover:bg-page focus-visible:bg-page focus-visible:outline-2 focus-visible:outline-brand">
            <span className="flex items-center gap-2 text-[14px] font-semibold">{s.name}{s.premium && !premium ? <ProPill freeOnly testId="services-item-pill" /> : null}</span>
            <span className="text-[12px] text-muted">{s.description}</span>
          </Link>
        ))}
        <div className="px-3 py-2.5 text-[12px] text-muted-2">More services coming</div>
      </div>
    </div>
  ); // prettier-ignore
}
