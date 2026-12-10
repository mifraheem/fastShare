"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { extractRoomCode } from "@/lib/format";

const LENGTH = 6;

interface CodeInputProps {
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
  id?: string;
  autoFocus?: boolean;
  /** Raw pasted text (e.g. a full invite link, which may carry an encryption key) */
  onPasteText?: (text: string) => void;
}

/**
 * Six character slots backed by a single real <input>, so typing, paste,
 * autofill and screen readers all behave like a normal text field.
 */
export function CodeInput({ value, onChange, invalid, id, autoFocus, onPasteText }: CodeInputProps) {
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Desktop only: on phones, focusing would throw the keyboard over the page
  useEffect(() => {
    if (autoFocus && matchMedia("(hover: hover)").matches) inputRef.current?.focus();
  }, [autoFocus]);

  return (
    <div className="relative">
      <input
        ref={inputRef}
        id={id}
        value={value}
        onChange={(e) => onChange(extractRoomCode(e.target.value))}
        // A whole invite link is longer than 6 chars: take it from the clipboard before maxLength cuts it
        onPaste={(e) => {
          e.preventDefault();
          const text = e.clipboardData.getData("text");
          onPasteText?.(text);
          onChange(extractRoomCode(text));
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        maxLength={LENGTH}
        autoComplete="off"
        autoCapitalize="characters"
        enterKeyHint="go"
        spellCheck={false}
        aria-invalid={invalid || undefined}
        className="absolute inset-0 z-10 w-full cursor-text text-base opacity-0"
      />
      <div className="grid grid-cols-6 gap-1.5 sm:gap-2" aria-hidden>
        {Array.from({ length: LENGTH }, (_, i) => {
          const active = focused && (i === value.length || (i === LENGTH - 1 && value.length === LENGTH));
          return (
            <div
              key={i}
              className={cn(
                "flex h-14 items-center justify-center rounded-lg border bg-background font-mono text-2xl font-medium transition-colors",
                active && "border-primary ring-2 ring-primary/20",
                invalid && !active && "border-destructive/60"
              )}
            >
              {value[i] ?? (active ? <span className="h-6 w-px animate-pulse bg-foreground" /> : "")}
            </div>
          );
        })}
      </div>
    </div>
  );
}
