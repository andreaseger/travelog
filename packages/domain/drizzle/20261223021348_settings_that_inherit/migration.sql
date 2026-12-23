-- Settings inherit: all Trips → Trip → Stop, null meaning inherited. Written by hand: drizzle-kit
-- would rebuild `trip` and `destination` to make their columns nullable, and with foreign keys on
-- (they cannot be switched off inside the migrator's transaction) dropping `trip` deletes every row
-- of the Trip. So each such column is added again as nullable, filled, and takes the old one's name.
CREATE TABLE `trip_defaults` (
	`id` text PRIMARY KEY,
	`home_name` text,
	`home_time_zone` text,
	`day_start` text,
	`currency` text,
	`totals_currency` text,
	`local_names` text,
	`reach_km` integer,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `idea` ADD `local_name_hidden` integer DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE `passkey` ADD `last_used_at` integer;
--> statement-breakpoint
ALTER TABLE `destination` ADD `local_name_hidden` integer DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE `destination` ADD `currency` text;
--> statement-breakpoint
ALTER TABLE `trip` ADD `totals_currency` text;
--> statement-breakpoint
ALTER TABLE `trip` ADD `local_names` text;
--> statement-breakpoint
ALTER TABLE `trip` ADD `reach_km` integer;
--> statement-breakpoint
ALTER TABLE `trip` ADD `dismissed_countries` text DEFAULT '[]' NOT NULL;
--> statement-breakpoint
-- A price without a currency was in its Trip's currency, which now can be inherited and change:
-- it gets that currency for good.
UPDATE `stay` SET `currency` = (
	SELECT t.`currency` FROM `trip` t JOIN `stop` s ON s.`trip_id` = t.`id` WHERE s.`id` = `stay`.`stop_id`
)
WHERE `price` IS NOT NULL AND `currency` IS NULL;
--> statement-breakpoint
UPDATE `leg_option` SET `currency` = (
	SELECT t.`currency` FROM `trip` t JOIN `leg` l ON l.`trip_id` = t.`id` WHERE l.`id` = `leg_option`.`leg_id`
)
WHERE `price` IS NOT NULL AND `currency` IS NULL;
--> statement-breakpoint
UPDATE `plan_entry` SET `currency` = (SELECT t.`currency` FROM `trip` t WHERE t.`id` = `plan_entry`.`trip_id`)
WHERE `price` IS NOT NULL AND `currency` IS NULL;
--> statement-breakpoint
-- A reach, day start or currency that is the default becomes inherited; any other is the Trip's or
-- the Destination's own. Every Trip keeps its Home, so a new default Home never relabels it.
ALTER TABLE `destination` ADD `__reach_km` integer;
--> statement-breakpoint
UPDATE `destination` SET `__reach_km` = nullif(`reach_km`, 130);
--> statement-breakpoint
ALTER TABLE `destination` DROP COLUMN `reach_km`;
--> statement-breakpoint
ALTER TABLE `destination` RENAME COLUMN `__reach_km` TO `reach_km`;
--> statement-breakpoint
ALTER TABLE `trip` ADD `__home_name` text;
--> statement-breakpoint
ALTER TABLE `trip` ADD `__home_time_zone` text;
--> statement-breakpoint
ALTER TABLE `trip` ADD `__day_start` text;
--> statement-breakpoint
ALTER TABLE `trip` ADD `__currency` text;
--> statement-breakpoint
UPDATE `trip` SET
	`__home_name` = `home_name`,
	`__home_time_zone` = `home_time_zone`,
	`__day_start` = nullif(`day_start`, '09:00'),
	`__currency` = nullif(`currency`, 'EUR');
--> statement-breakpoint
ALTER TABLE `trip` DROP COLUMN `home_name`;
--> statement-breakpoint
ALTER TABLE `trip` DROP COLUMN `home_time_zone`;
--> statement-breakpoint
ALTER TABLE `trip` DROP COLUMN `day_start`;
--> statement-breakpoint
ALTER TABLE `trip` DROP COLUMN `currency`;
--> statement-breakpoint
ALTER TABLE `trip` RENAME COLUMN `__home_name` TO `home_name`;
--> statement-breakpoint
ALTER TABLE `trip` RENAME COLUMN `__home_time_zone` TO `home_time_zone`;
--> statement-breakpoint
ALTER TABLE `trip` RENAME COLUMN `__day_start` TO `day_start`;
--> statement-breakpoint
ALTER TABLE `trip` RENAME COLUMN `__currency` TO `currency`;
--> statement-breakpoint
-- Local names were always shown. A Trip that has any gets their languages switched on: those of its
-- Destinations, and for Ideas far from them what the name is written in. Names in no known language
-- show as soon as one is on, for which "und" (undetermined) stands in when there is no other.
UPDATE `destination` SET `lang` = CASE `country_code`
	WHEN 'JP' THEN 'ja' WHEN 'KR' THEN 'ko' WHEN 'CN' THEN 'zh-Hans'
	WHEN 'TW' THEN 'zh-Hant' WHEN 'HK' THEN 'zh-Hant' WHEN 'MO' THEN 'zh-Hant' WHEN 'TH' THEN 'th' END
WHERE `lang` IS NULL AND `local_name` IS NOT NULL;
--> statement-breakpoint
CREATE TABLE `__local` AS
SELECT `trip_id`, `local_name` AS `name`, `lang` FROM `destination` WHERE `local_name` IS NOT NULL
UNION ALL
SELECT `trip_id`, `local_name`, CASE
	WHEN `local_name` GLOB '*[가-힣]*' THEN 'ko'
	WHEN `local_name` GLOB '*[ぁ-ヿ]*' THEN 'ja'
	WHEN `local_name` GLOB '*[ก-๛]*' THEN 'th'
END
FROM `idea` WHERE `local_name` IS NOT NULL;
--> statement-breakpoint
INSERT INTO `__local` (`trip_id`, `name`, `lang`)
SELECT d.`trip_id`, NULL, d.`lang` FROM `destination` d
WHERE d.`lang` IS NOT NULL AND d.`trip_id` IN (SELECT `trip_id` FROM `__local`);
--> statement-breakpoint
-- Chinese characters alone could be Japanese too: they count as Chinese only where neither is on.
INSERT INTO `__local` (`trip_id`, `name`, `lang`)
SELECT DISTINCT l.`trip_id`, NULL, 'zh-Hans' FROM `__local` l
WHERE l.`lang` IS NULL AND l.`name` GLOB '*[一-鿿]*'
	AND NOT EXISTS (
		SELECT 1 FROM `__local` o WHERE o.`trip_id` = l.`trip_id` AND (o.`lang` LIKE 'ja%' OR o.`lang` LIKE 'zh%')
	);
--> statement-breakpoint
UPDATE `trip` SET `local_names` = coalesce(
	(
		SELECT json_group_array(`lang`) FROM (
			SELECT DISTINCT `lang` FROM `__local`
			WHERE `trip_id` = `trip`.`id` AND `lang` IS NOT NULL ORDER BY `lang`
		) HAVING count(*) > 0
	),
	'["und"]'
)
WHERE `id` IN (SELECT `trip_id` FROM `__local`);
--> statement-breakpoint
DROP TABLE `__local`;
