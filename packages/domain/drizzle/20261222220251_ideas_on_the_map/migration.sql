-- Ideas belong to the Trip and their spot on the map (ADR 0006). Written by hand around what
-- drizzle-kit generated, because rebuilding `idea` must not lose the Visits that refer to it:
-- foreign keys are on and cannot be switched off inside the migrator's transaction, so dropping the
-- old table deletes every plan_entry of a Visit. They wait in `__keep_plan_entry` meanwhile.
ALTER TABLE `destination` ADD `reach_km` integer DEFAULT 130 NOT NULL;
--> statement-breakpoint
ALTER TABLE `plan_entry` ADD `day_trip_from_id` text REFERENCES destination(id) ON DELETE SET NULL;
--> statement-breakpoint
-- A Visit that fitted its day because of a Day Trip (marked on the date, or the Destination's base)
-- stays accepted as one, from the Stop the route is at that day.
UPDATE `plan_entry` SET `day_trip_from_id` = (
	SELECT s.`destination_id`
	FROM `stop` s
	JOIN `idea` i ON i.`id` = `plan_entry`.`idea_id`
	JOIN `destination` d ON d.`id` = i.`destination_id`
	WHERE s.`trip_id` = `plan_entry`.`trip_id`
		AND s.`arrive_date` <= `plan_entry`.`date` AND `plan_entry`.`date` <= s.`depart_date`
		AND s.`destination_id` <> i.`destination_id`
		AND (
			s.`destination_id` = d.`base_destination_id`
			OR EXISTS (
				SELECT 1 FROM `day_trip` t
				WHERE t.`trip_id` = `plan_entry`.`trip_id` AND t.`date` = `plan_entry`.`date`
					AND t.`destination_id` = i.`destination_id`
			)
		)
	ORDER BY s.`position` DESC
	LIMIT 1
)
WHERE `idea_id` IS NOT NULL;
--> statement-breakpoint
-- A Day Trip marked on a date without a Visit there yet becomes a note on that day.
INSERT INTO `plan_entry` (`id`, `trip_id`, `date`, `position`, `kind`, `note`)
SELECT
	lower(hex(randomblob(16))), t.`trip_id`, t.`date`,
	(SELECT coalesce(max(e.`position`) + 1, 0) FROM `plan_entry` e WHERE e.`trip_id` = t.`trip_id` AND e.`date` = t.`date`)
		+ row_number() OVER (PARTITION BY t.`trip_id`, t.`date` ORDER BY t.`created_at`, t.`id`) - 1,
	'note', 'Day trip to ' || d.`name`
FROM `day_trip` t
JOIN `destination` d ON d.`id` = t.`destination_id`
WHERE NOT EXISTS (
	SELECT 1 FROM `plan_entry` e JOIN `idea` i ON i.`id` = e.`idea_id`
	WHERE e.`trip_id` = t.`trip_id` AND e.`date` = t.`date` AND i.`destination_id` = t.`destination_id`
);
--> statement-breakpoint
-- Destinations that only held Ideas for a Day Trip: no Stop, and nothing of their own that would go
-- with them. An Idea without a location is known to be there by its Destination alone, so that counts.
CREATE TABLE `__container` AS
SELECT d.`id` FROM `destination` d
WHERE trim(d.`notes`) = ''
	AND EXISTS (SELECT 1 FROM `idea` i WHERE i.`destination_id` = d.`id`)
	AND NOT EXISTS (
		SELECT 1 FROM `idea` i WHERE i.`destination_id` = d.`id` AND (i.`lat` IS NULL OR i.`lng` IS NULL)
	)
	AND NOT EXISTS (SELECT 1 FROM `stop` s WHERE s.`destination_id` = d.`id`)
	AND NOT EXISTS (SELECT 1 FROM `segment` g WHERE g.`stopover_destination_id` = d.`id`)
	AND NOT EXISTS (SELECT 1 FROM `todo` t WHERE t.`link_id` = d.`id`)
	AND NOT EXISTS (SELECT 1 FROM `inbox_item` b WHERE b.`destination_hint_id` = d.`id`)
	AND NOT EXISTS (SELECT 1 FROM `attachment` a WHERE a.`owner_id` = d.`id`);
--> statement-breakpoint
CREATE TABLE `__keep_plan_entry` AS SELECT * FROM `plan_entry`;
--> statement-breakpoint
DELETE FROM `plan_entry`;
--> statement-breakpoint
CREATE TABLE `__new_idea` (
	`id` text PRIMARY KEY,
	`trip_id` text NOT NULL,
	`destination_id` text,
	`name` text NOT NULL,
	`local_name` text,
	`category` text DEFAULT 'activity' NOT NULL,
	`priority` text DEFAULT 'want' NOT NULL,
	`duration_min` integer DEFAULT 60 NOT NULL,
	`place_ref` text,
	`lat` real,
	`lng` real,
	`coords_fetched_at` text,
	`address` text,
	`notes` text DEFAULT '' NOT NULL,
	`links` text DEFAULT '[]' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT `fk_idea_trip_id_trip_id_fk` FOREIGN KEY (`trip_id`) REFERENCES `trip`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_idea_destination_id_destination_id_fk` FOREIGN KEY (`destination_id`) REFERENCES `destination`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
-- An Idea keeps its Destination as its pin, unless its spot on the map says enough: in a container,
-- or within the Destination's reach (125 of its 130 km, by the flat-earth formula with cos() as a
-- series, which not every SQLite has).
INSERT INTO `__new_idea`(`id`, `trip_id`, `destination_id`, `name`, `local_name`, `category`, `priority`, `duration_min`, `place_ref`, `lat`, `lng`, `coords_fetched_at`, `address`, `notes`, `links`, `created_at`, `updated_at`)
SELECT
	n.`id`, n.`trip_id`,
	CASE
		WHEN n.`destination_id` IN (SELECT `id` FROM `__container`) THEN NULL
		WHEN n.`dy` * n.`dy` + n.`dx` * n.`dx` * n.`cos` * n.`cos` <= 125.0 * 125.0 THEN NULL
		ELSE n.`destination_id`
	END,
	n.`name`, n.`local_name`, n.`category`, n.`priority`, n.`duration_min`, n.`place_ref`, n.`lat`, n.`lng`, n.`coords_fetched_at`, n.`address`, n.`notes`, n.`links`, n.`created_at`, n.`updated_at`
FROM (
	SELECT m.*, 1 - m.`x2` / 2 + m.`x2` * m.`x2` / 24 - m.`x2` * m.`x2` * m.`x2` / 720 AS `cos`
	FROM (
		SELECT
			i.*, d.`trip_id` AS `trip_id`,
			(i.`lat` - d.`lat`) * 111.2 AS `dy`,
			(i.`lng` - d.`lng`) * 111.2 AS `dx`,
			((i.`lat` + d.`lat`) / 2 * 0.0174532925) * ((i.`lat` + d.`lat`) / 2 * 0.0174532925) AS `x2`
		FROM `idea` i JOIN `destination` d ON d.`id` = i.`destination_id`
	) m
) n;
--> statement-breakpoint
DROP TABLE `idea`;
--> statement-breakpoint
ALTER TABLE `__new_idea` RENAME TO `idea`;
--> statement-breakpoint
CREATE INDEX `idea_trip` ON `idea` (`trip_id`);
--> statement-breakpoint
CREATE INDEX `idea_destination` ON `idea` (`destination_id`);
--> statement-breakpoint
INSERT INTO `plan_entry` (`id`, `trip_id`, `date`, `position`, `after_block`, `kind`, `idea_id`, `note`, `anchor_time`, `duration_min`, `status`, `hop_mode`, `hop_minutes`, `price`, `currency`, `created_at`, `updated_at`, `day_trip_from_id`)
SELECT `id`, `trip_id`, `date`, `position`, `after_block`, `kind`, `idea_id`, `note`, `anchor_time`, `duration_min`, `status`, `hop_mode`, `hop_minutes`, `price`, `currency`, `created_at`, `updated_at`, `day_trip_from_id` FROM `__keep_plan_entry`;
--> statement-breakpoint
DROP TABLE `__keep_plan_entry`;
--> statement-breakpoint
DROP TABLE `day_trip`;
--> statement-breakpoint
DELETE FROM `destination` WHERE `id` IN (SELECT `id` FROM `__container`);
--> statement-breakpoint
DROP TABLE `__container`;
--> statement-breakpoint
ALTER TABLE `destination` DROP COLUMN `base_destination_id`;
