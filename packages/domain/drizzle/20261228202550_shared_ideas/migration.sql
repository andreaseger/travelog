-- Ideas are shared by all Trips (ADR 0010). The statements that move the data are written by hand,
-- between what drizzle-kit generated. No table is rebuilt, so nothing cascades.
CREATE TABLE `spot` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`local_name` text,
	`local_name_hidden` integer DEFAULT false NOT NULL,
	`category` text DEFAULT 'activity' NOT NULL,
	`duration_min` integer DEFAULT 60 NOT NULL,
	`place_ref` text,
	`lat` real,
	`lng` real,
	`coords_fetched_at` text,
	`address` text,
	`notes` text DEFAULT '' NOT NULL,
	`links` text DEFAULT '[]' NOT NULL,
	`not_same_as` text DEFAULT '[]' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `idea` ADD `spot_id` text REFERENCES spot(id) ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE `idea` ADD `hidden_at` text;--> statement-breakpoint
ALTER TABLE `idea` ADD `own_notes` text;--> statement-breakpoint
ALTER TABLE `idea` ADD `own_duration_min` integer;--> statement-breakpoint
-- What was one row per Trip is now a shared spot and the Trip's own row, which keeps its id: Visits,
-- Documents, To-dos and writes still waiting on a phone refer to it.
CREATE TABLE `__same` AS
-- The same place on two Trips: the same reference, or the same name within about 1 km.
SELECT a.`id` AS `a`, b.`id` AS `b`
FROM `idea` a JOIN `idea` b ON a.`trip_id` <> b.`trip_id` AND (
	a.`place_ref` = b.`place_ref`
	OR (
		lower(trim(a.`name`)) = lower(trim(b.`name`))
		AND abs(a.`lat` - b.`lat`) < 0.009
		AND abs(a.`lng` - b.`lng`) * max(0.1, 1 - a.`lat` * a.`lat` / 8100.0) < 0.009
	)
);
--> statement-breakpoint
CREATE TABLE `__group` AS
WITH RECURSIVE r(`id`, `g`) AS (
	SELECT `id`, `id` FROM `idea`
	UNION
	SELECT s.`b`, r.`g` FROM r JOIN `__same` s ON s.`a` = r.`id`
)
SELECT `id`, min(`g`) AS `g` FROM r GROUP BY `id`;
--> statement-breakpoint
-- Two Ideas of one Trip never become one: whoever kept both meant both.
UPDATE `__group` SET `g` = `id` WHERE `g` IN (
	SELECT x.`g` FROM `__group` x JOIN `idea` i ON i.`id` = x.`id` GROUP BY x.`g`, i.`trip_id` HAVING count(*) > 1
);
--> statement-breakpoint
-- The spot takes its id, name and position from the Idea that knows its place, else the oldest.
CREATE TABLE `__main` AS
SELECT `g`, `id` FROM (
	SELECT x.`g`, i.`id`, row_number() OVER (
		PARTITION BY x.`g` ORDER BY i.`place_ref` IS NULL, i.`lat` IS NULL, i.`created_at`, i.`id`
	) AS `n`
	FROM `__group` x JOIN `idea` i ON i.`id` = x.`id`
) WHERE `n` = 1;
--> statement-breakpoint
CREATE INDEX `__group_g` ON `__group` (`g`);
--> statement-breakpoint
INSERT INTO `spot` (`id`, `name`, `local_name`, `local_name_hidden`, `category`, `duration_min`, `place_ref`, `lat`, `lng`, `coords_fetched_at`, `address`, `notes`, `links`, `created_at`, `updated_at`)
SELECT
	i.`id`, i.`name`,
	coalesce(i.`local_name`, (SELECT o.`local_name` FROM `__group` x JOIN `idea` o ON o.`id` = x.`id` WHERE x.`g` = m.`g` AND o.`local_name` IS NOT NULL ORDER BY o.`created_at`, o.`id` LIMIT 1)),
	i.`local_name_hidden`, i.`category`, i.`duration_min`, i.`place_ref`, i.`lat`, i.`lng`, i.`coords_fetched_at`,
	coalesce(i.`address`, (SELECT o.`address` FROM `__group` x JOIN `idea` o ON o.`id` = x.`id` WHERE x.`g` = m.`g` AND o.`address` IS NOT NULL ORDER BY o.`created_at`, o.`id` LIMIT 1)),
	coalesce((SELECT o.`notes` FROM `__group` x JOIN `idea` o ON o.`id` = x.`id` WHERE x.`g` = m.`g` AND trim(o.`notes`) <> '' ORDER BY o.`created_at`, o.`id` LIMIT 1), ''),
	(SELECT json_group_array(`value`) FROM (SELECT DISTINCT l.`value` FROM `__group` x JOIN `idea` o ON o.`id` = x.`id`, json_each(CASE WHEN json_valid(o.`links`) THEN o.`links` ELSE '[]' END) l WHERE x.`g` = m.`g`)),
	(SELECT min(o.`created_at`) FROM `__group` x JOIN `idea` o ON o.`id` = x.`id` WHERE x.`g` = m.`g`),
	i.`updated_at`
FROM `__main` m JOIN `idea` i ON i.`id` = m.`id`;
--> statement-breakpoint
UPDATE `idea` SET `spot_id` = (SELECT m.`id` FROM `__group` x JOIN `__main` m ON m.`g` = x.`g` WHERE x.`id` = `idea`.`id`);
--> statement-breakpoint
-- Where the shared one says something else, the Trip keeps its own: no note is lost and no day moves.
UPDATE `idea` SET `own_notes` = `notes`
WHERE trim(`notes`) <> '' AND `notes` <> (SELECT s.`notes` FROM `spot` s WHERE s.`id` = `idea`.`spot_id`);
--> statement-breakpoint
UPDATE `idea` SET `own_duration_min` = `duration_min`
WHERE `duration_min` <> (SELECT s.`duration_min` FROM `spot` s WHERE s.`id` = `idea`.`spot_id`);
--> statement-breakpoint
DROP TABLE `__main`;
--> statement-breakpoint
DROP TABLE `__group`;
--> statement-breakpoint
DROP TABLE `__same`;
--> statement-breakpoint
CREATE INDEX `spot_place_ref` ON `spot` (`place_ref`);--> statement-breakpoint
CREATE INDEX `idea_spot` ON `idea` (`spot_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `idea_once` ON `idea` (`trip_id`,`spot_id`);--> statement-breakpoint
ALTER TABLE `idea` DROP COLUMN `name`;--> statement-breakpoint
ALTER TABLE `idea` DROP COLUMN `local_name`;--> statement-breakpoint
ALTER TABLE `idea` DROP COLUMN `local_name_hidden`;--> statement-breakpoint
ALTER TABLE `idea` DROP COLUMN `category`;--> statement-breakpoint
ALTER TABLE `idea` DROP COLUMN `duration_min`;--> statement-breakpoint
ALTER TABLE `idea` DROP COLUMN `place_ref`;--> statement-breakpoint
ALTER TABLE `idea` DROP COLUMN `lat`;--> statement-breakpoint
ALTER TABLE `idea` DROP COLUMN `lng`;--> statement-breakpoint
ALTER TABLE `idea` DROP COLUMN `coords_fetched_at`;--> statement-breakpoint
ALTER TABLE `idea` DROP COLUMN `address`;--> statement-breakpoint
ALTER TABLE `idea` DROP COLUMN `notes`;--> statement-breakpoint
ALTER TABLE `idea` DROP COLUMN `links`;