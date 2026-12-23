CREATE TABLE `place_cache` (
	`ref` text NOT NULL,
	`language` text NOT NULL,
	`data` text NOT NULL,
	`full` integer NOT NULL,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `place_cache_pk` ON `place_cache` (`ref`,`language`);