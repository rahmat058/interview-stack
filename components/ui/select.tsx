"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { Icon } from "./icon";
import { cn } from "@/lib/utils/cn";

export interface SelectOption {
  value: string;
  label: string;
}

export interface SelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  label: string;
  className?: string;
}

interface PanelPosition {
  placement: "top" | "bottom";
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
}

export function Select({ value, onChange, options, label, className }: SelectProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [position, setPosition] = useState<PanelPosition | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<(HTMLDivElement | null)[]>([]);
  const listboxId = useId();

  const selectedIndex = options.findIndex((option) => option.value === value);
  const selectedOption = selectedIndex >= 0 ? options[selectedIndex] : undefined;
  const safeActiveIndex = Math.min(activeIndex, Math.max(0, options.length - 1));
  const activeOption = options[safeActiveIndex];

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;

    const rect = trigger.getBoundingClientRect();
    const padding = 8;
    const width = Math.max(rect.width, 168);
    const left = Math.min(
      Math.max(padding, rect.left),
      Math.max(padding, window.innerWidth - width - padding)
    );
    const spaceBelow = window.innerHeight - rect.bottom - padding;
    const spaceAbove = rect.top - padding;
    const openAbove = spaceBelow < 168 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(96, Math.min(320, openAbove ? spaceAbove : spaceBelow));

    if (openAbove) {
      setPosition({
        placement: "top",
        bottom: window.innerHeight - rect.top + 6,
        left,
        width,
        maxHeight,
      });
    } else {
      setPosition({
        placement: "bottom",
        top: rect.bottom + 6,
        left,
        width,
        maxHeight,
      });
    }
  }, []);

  const openMenu = useCallback(() => {
    updatePosition();
    const index = options.findIndex((option) => option.value === value);
    setActiveIndex(index >= 0 ? index : 0);
    setOpen(true);
  }, [options, value, updatePosition]);

  function closeMenu() {
    setOpen(false);
  }

  function selectOption(option: SelectOption) {
    onChange(option.value);
    closeMenu();
    triggerRef.current?.focus();
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!options.length) return;
      if (!open) {
        openMenu();
        return;
      }
      setActiveIndex((index) => {
        const next = event.key === "ArrowDown" ? index + 1 : index - 1;
        return (next + options.length) % options.length;
      });
      return;
    }

    if (event.key === "Home" || event.key === "End") {
      if (!open) return;
      event.preventDefault();
      setActiveIndex(event.key === "Home" ? 0 : options.length - 1);
      return;
    }

    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (!open) {
        openMenu();
        return;
      }
      if (activeOption) selectOption(activeOption);
      return;
    }

    if (event.key === "Escape" && open) {
      event.preventDefault();
      closeMenu();
    }
  }

  useEffect(() => {
    if (!open) return;

    updatePosition();
    const handleScroll = () => updatePosition();
    const handleResize = () => updatePosition();

    window.addEventListener("scroll", handleScroll, true);
    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("scroll", handleScroll, true);
      window.removeEventListener("resize", handleResize);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || listRef.current?.contains(target)) {
        return;
      }
      closeMenu();
    };

    const handleFocusIn = (event: FocusEvent) => {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || listRef.current?.contains(target)) {
        return;
      }
      closeMenu();
    };

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("focusin", handleFocusIn);

    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("focusin", handleFocusIn);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    optionRefs.current[safeActiveIndex]?.scrollIntoView({ block: "nearest" });
  }, [open, safeActiveIndex]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={
          open && activeOption ? `${listboxId}-option-${safeActiveIndex}` : undefined
        }
        aria-label={`${label}: ${selectedOption?.label ?? "Select"}`}
        onClick={() => (open ? closeMenu() : openMenu())}
        onKeyDown={handleKeyDown}
        className={cn(
          "flex h-10 min-w-[8.5rem] items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 text-sm text-foreground outline-none transition-colors hover:border-border-strong focus:border-accent/50 focus-visible:ring-2 focus-visible:ring-ring/70",
          open && "border-accent/50 ring-2 ring-ring/70",
          className
        )}
      >
        <span className="min-w-0 truncate">{selectedOption?.label ?? "Select…"}</span>
        <Icon
          name="ChevronDown"
          className={cn(
            "size-4 shrink-0 text-muted transition-transform",
            open && "rotate-180"
          )}
        />
      </button>

      {open && position
        ? createPortal(
            <div
              ref={listRef}
              id={listboxId}
              role="listbox"
              aria-label={label}
              className="fixed z-[80] overflow-y-auto overscroll-contain rounded-xl border border-border bg-surface p-1 shadow-xl shadow-black/20"
              style={{
                left: position.left,
                width: position.width,
                maxHeight: position.maxHeight,
                ...(position.placement === "bottom"
                  ? { top: position.top }
                  : { bottom: position.bottom }),
              }}
            >
              {options.map((option, index) => {
                const selected = option.value === value;
                const active = index === safeActiveIndex;

                return (
                  <div
                    key={option.value}
                    ref={(node) => {
                      optionRefs.current[index] = node;
                    }}
                    id={`${listboxId}-option-${index}`}
                    role="option"
                    aria-selected={selected}
                    tabIndex={-1}
                    onMouseEnter={() => setActiveIndex(index)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => selectOption(option)}
                    className={cn(
                      "flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-sm transition-colors",
                      active
                        ? "bg-accent/10 text-foreground"
                        : "text-muted-strong hover:bg-surface-2 hover:text-foreground"
                    )}
                  >
                    <span className="min-w-0 truncate">{option.label}</span>
                    {selected ? (
                      <Icon name="Check" className="size-3.5 shrink-0 text-accent" />
                    ) : null}
                  </div>
                );
              })}
            </div>,
            document.body
          )
        : null}
    </>
  );
}
