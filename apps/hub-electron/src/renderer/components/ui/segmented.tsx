import { cn } from "../../lib/utils.js";

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
}: {
  value: T;
  onChange: (value: T) => void;
  options: { value: T; label: string }[];
  className?: string;
}) {
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));
  return (
    <div className={cn("ui-segmented", className)} role="group">
      {options.map((opt, index) => (
        <button
          key={opt.value}
          type="button"
          aria-pressed={value === opt.value}
          tabIndex={index === selectedIndex ? 0 : -1}
          onClick={() => onChange(opt.value)}
          onKeyDown={(event) => {
            if (event.altKey || event.ctrlKey || event.metaKey) return;
            let target: number;
            switch (event.key) {
              case "ArrowLeft": target = (index + options.length - 1) % options.length; break;
              case "ArrowRight": target = (index + 1) % options.length; break;
              case "Home": target = 0; break;
              case "End": target = options.length - 1; break;
              default: return;
            }
            event.preventDefault();
            event.stopPropagation();
            const next = options[target];
            if (!next) return;
            event.currentTarget.parentElement?.querySelectorAll("button")[target]?.focus();
            if (next.value !== value) onChange(next.value);
          }}
          className={cn("ui-segmented-item", value === opt.value && "active")}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
