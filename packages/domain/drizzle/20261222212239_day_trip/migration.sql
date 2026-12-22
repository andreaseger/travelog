CREATE TABLE `day_trip` (
	`id` text PRIMARY KEY,
	`trip_id` text NOT NULL,
	`date` text NOT NULL,
	`destination_id` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT `fk_day_trip_trip_id_trip_id_fk` FOREIGN KEY (`trip_id`) REFERENCES `trip`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_day_trip_destination_id_destination_id_fk` FOREIGN KEY (`destination_id`) REFERENCES `destination`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX `day_trip_once` ON `day_trip` (`trip_id`,`date`,`destination_id`);