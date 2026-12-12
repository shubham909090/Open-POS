import { type ReactNode } from "react";
import { cn } from "../../lib/utils.js";

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("empty-state min-w-0 break-words", className)}>
      {icon ? <div className="mb-1 text-[var(--teal)]" aria-hidden>{icon}</div> : null}
      <div className="grid min-w-0 gap-1" aria-live="polite" aria-atomic="true">
        <p className="text-sm font-semibold text-ink">{title}</p>
        {description ? <p className="max-w-xs text-xs leading-relaxed text-muted">{description}</p> : null}
      </div>
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
