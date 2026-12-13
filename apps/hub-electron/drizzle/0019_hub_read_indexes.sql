CREATE INDEX `idx_kots_order_created` ON `kots` (`order_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `idx_kots_sequence` ON `kots` (`sequence`);--> statement-breakpoint
CREATE INDEX `idx_orders_pos_day_status` ON `orders` (`pos_day_id`,`status`);--> statement-breakpoint
CREATE INDEX `idx_print_jobs_created` ON `print_jobs` (`created_at`);