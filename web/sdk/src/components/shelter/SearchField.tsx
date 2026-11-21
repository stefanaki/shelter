// A search box that reports what was typed when it is sent.
import { useRef } from "react";
import { Input } from "../ui/input";

export interface SearchFieldProps {
  /** The field's name, and its placeholder when it has none of its own. */
  label: string;
  placeholder?: string;
  maxLength?: number;
  defaultValue?: string;
  /** The text, trimmed; never empty. */
  onSearch(text: string): void;
}

export function SearchField({ label, placeholder, maxLength, defaultValue, onSearch }: SearchFieldProps) {
  const input = useRef<HTMLInputElement | null>(null);
  return (
    <form
      role="search"
      className="flex min-w-0"
      onSubmit={(e) => {
        e.preventDefault();
        const text = input.current?.value.trim() ?? "";
        if (text) onSearch(text);
      }}
    >
      <Input
        ref={input}
        type="search"
        aria-label={label}
        placeholder={placeholder ?? label}
        maxLength={maxLength}
        defaultValue={defaultValue}
        enterKeyHint="search"
        className="min-w-0"
      />
    </form>
  );
}
