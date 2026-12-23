ALTER TABLE `leg_option` ADD `title_custom` integer DEFAULT false NOT NULL;--> statement-breakpoint
-- Titles that are just the mode's name ("Train") were defaulted; every other title was given.
UPDATE `leg_option` SET `title_custom` = true WHERE `mode` IS NULL OR `title` <> CASE `mode` WHEN 'flight' THEN 'Flight' WHEN 'train' THEN 'Train' WHEN 'bus' THEN 'Bus' WHEN 'ferry' THEN 'Ferry' WHEN 'car' THEN 'Car' END;
