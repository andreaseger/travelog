-- A title nobody gave names the Segments' modes now, not the tag: "Train" with a bus after it is "Train + Bus".
UPDATE `leg_option` SET `title` = (
  SELECT group_concat(`name`, ' + ') FROM (
    SELECT CASE `mode` WHEN 'flight' THEN 'Flight' WHEN 'train' THEN 'Train' WHEN 'bus' THEN 'Bus' WHEN 'ferry' THEN 'Ferry' WHEN 'car' THEN 'Car' END AS `name`
    FROM `segment` WHERE `segment`.`leg_option_id` = `leg_option`.`id` GROUP BY `mode` ORDER BY min(`position`)
  )
) WHERE `title_custom` = false AND EXISTS (SELECT 1 FROM `segment` WHERE `segment`.`leg_option_id` = `leg_option`.`id`);
