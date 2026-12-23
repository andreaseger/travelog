CREATE TABLE `document` (
	`id` text PRIMARY KEY,
	`trip_id` text NOT NULL,
	`owner_type` text NOT NULL,
	`owner_id` text NOT NULL,
	`paperless_id` integer NOT NULL,
	`title` text NOT NULL,
	`mime` text NOT NULL,
	`pages` integer,
	`size` integer,
	`date` text,
	`linked_by` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`removed_at` text,
	`removed_by` text,
	CONSTRAINT `fk_document_trip_id_trip_id_fk` FOREIGN KEY (`trip_id`) REFERENCES `trip`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `document_dismissal` (
	`trip_id` text NOT NULL,
	`paperless_id` integer NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT `fk_document_dismissal_trip_id_trip_id_fk` FOREIGN KEY (`trip_id`) REFERENCES `trip`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `document_upload` (
	`id` text PRIMARY KEY,
	`trip_id` text NOT NULL,
	`owner_type` text NOT NULL,
	`owner_id` text NOT NULL,
	`title` text NOT NULL,
	`mime` text NOT NULL,
	`task_id` text NOT NULL,
	`uploaded_by` text NOT NULL,
	`problem` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT `fk_document_upload_trip_id_trip_id_fk` FOREIGN KEY (`trip_id`) REFERENCES `trip`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `paperless_connection` (
	`id` text PRIMARY KEY,
	`since` text NOT NULL,
	`tags_refused` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `paperless_trip_tag` (
	`trip_id` text PRIMARY KEY,
	`tag_id` integer NOT NULL,
	`trip_name` text NOT NULL,
	`made` integer NOT NULL,
	CONSTRAINT `fk_paperless_trip_tag_trip_id_trip_id_fk` FOREIGN KEY (`trip_id`) REFERENCES `trip`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
DROP INDEX `attachment_owner`;--> statement-breakpoint
CREATE INDEX `document_trip` ON `document` (`trip_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `document_once` ON `document` (`owner_type`,`owner_id`,`paperless_id`) WHERE removed_at is null;--> statement-breakpoint
CREATE UNIQUE INDEX `document_dismissal_pk` ON `document_dismissal` (`trip_id`,`paperless_id`);--> statement-breakpoint
CREATE INDEX `document_upload_trip` ON `document_upload` (`trip_id`);--> statement-breakpoint
DROP TABLE `attachment`;