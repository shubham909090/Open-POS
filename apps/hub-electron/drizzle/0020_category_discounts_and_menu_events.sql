CREATE TABLE `menu_events` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`created_at` text NOT NULL,
	`deleted_at` text
);
--> statement-breakpoint
ALTER TABLE `alcohol_profiles` ADD `stock_item_id` text REFERENCES menu_items(id);--> statement-breakpoint
ALTER TABLE `bills` ADD `discounts_json` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `menu_items` ADD `event_id` text REFERENCES menu_events(id);