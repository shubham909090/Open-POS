import { cva, type VariantProps } from "class-variance-authority";
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import { type HTMLAttributes } from "react";
import { cn } from "../../lib/utils.js";

const noticeVariants = cva("ui-notice", {
  variants: { variant: { info: "", success: "ui-notice-success", warning: "ui-notice-warning", error: "ui-notice-error" } },
  defaultVariants: { variant: "info" },
});

export interface NoticeProps extends HTMLAttributes<HTMLDivElement>, VariantProps<typeof noticeVariants> {}

const icons = { info: Info, success: CircleCheck, warning: TriangleAlert, error: CircleAlert };

export function Notice({ className, variant, children, ...props }: NoticeProps) {
  const Icon = icons[variant ?? "info"];
  return (
    <div role={variant === "error" ? "alert" : "status"} className={cn(noticeVariants({ variant }), className)} {...props}>
      <Icon size={17} aria-hidden />
      {children}
    </div>
  );
}
