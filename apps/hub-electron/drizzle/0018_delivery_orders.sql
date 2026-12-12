CREATE TABLE `delivery_channels` (
	`scope` text NOT NULL,
	`provider` text NOT NULL,
	`store_ref` text NOT NULL,
	`enabled` integer NOT NULL,
	`last_received_at` text,
	PRIMARY KEY(`scope`, `provider`)
);
--> statement-breakpoint
CREATE TABLE `delivery_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`scope` text NOT NULL,
	`remote_id` text,
	`store_ref` text,
	`provider` text NOT NULL,
	`reference` text NOT NULL,
	`details` text NOT NULL,
	`stage` text NOT NULL,
	`placed_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`changes` text NOT NULL,
	`cancellation_requested` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `delivery_remote_id` ON `delivery_orders` (`scope`,`remote_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `delivery_manual_ref` ON `delivery_orders` (`provider`,`reference`) WHERE scope = 'manual';--> statement-breakpoint
CREATE INDEX `delivery_stage_time` ON `delivery_orders` (`scope`,`stage`,`updated_at`);