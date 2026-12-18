CREATE TABLE `exchange_rate` (
	`date` text NOT NULL,
	`currency` text NOT NULL,
	`rate` real NOT NULL,
	`rate_date` text NOT NULL,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `stay` ADD `coords_fetched_at` text;--> statement-breakpoint
CREATE UNIQUE INDEX `exchange_rate_pk` ON `exchange_rate` (`date`,`currency`);