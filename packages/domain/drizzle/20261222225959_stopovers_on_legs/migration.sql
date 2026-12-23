CREATE TABLE `leg_stopover` (
	`id` text PRIMARY KEY,
	`leg_id` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`name` text NOT NULL,
	`lat` real,
	`lng` real,
	`selected_option_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT `fk_leg_stopover_leg_id_leg_id_fk` FOREIGN KEY (`leg_id`) REFERENCES `leg`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `leg_option` ADD `from_stopover_id` text;--> statement-breakpoint
ALTER TABLE `leg_option` ADD `to_stopover_id` text;--> statement-breakpoint
CREATE INDEX `leg_stopover_leg` ON `leg_stopover` (`leg_id`);