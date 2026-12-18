CREATE TABLE `attachment` (
	`id` text PRIMARY KEY,
	`trip_id` text NOT NULL,
	`owner_type` text NOT NULL,
	`owner_id` text NOT NULL,
	`filename` text NOT NULL,
	`mime` text NOT NULL,
	`size` integer NOT NULL,
	`path` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT `fk_attachment_trip_id_trip_id_fk` FOREIGN KEY (`trip_id`) REFERENCES `trip`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `change` (
	`id` text PRIMARY KEY,
	`trip_id` text NOT NULL,
	`entity` text NOT NULL,
	`entity_id` text NOT NULL,
	`action` text NOT NULL,
	`fields` text,
	`actor_type` text NOT NULL,
	`actor_id` text,
	`actor_name` text,
	`device` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `day_plan` (
	`id` text PRIMARY KEY,
	`trip_id` text NOT NULL,
	`date` text NOT NULL,
	`start_time` text,
	`end_time` text,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT `fk_day_plan_trip_id_trip_id_fk` FOREIGN KEY (`trip_id`) REFERENCES `trip`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `destination` (
	`id` text PRIMARY KEY,
	`trip_id` text NOT NULL,
	`name` text NOT NULL,
	`local_name` text,
	`lang` text,
	`country_code` text,
	`place_ref` text,
	`lat` real,
	`lng` real,
	`coords_fetched_at` text,
	`time_zone` text NOT NULL,
	`base_destination_id` text,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT `fk_destination_trip_id_trip_id_fk` FOREIGN KEY (`trip_id`) REFERENCES `trip`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `exchange_rate` (
	`date` text NOT NULL,
	`currency` text NOT NULL,
	`rate` real NOT NULL,
	`rate_date` text NOT NULL,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `idea` (
	`id` text PRIMARY KEY,
	`destination_id` text NOT NULL,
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
	CONSTRAINT `fk_idea_destination_id_destination_id_fk` FOREIGN KEY (`destination_id`) REFERENCES `destination`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `idempotency_key` (
	`key` text PRIMARY KEY,
	`principal` text NOT NULL,
	`status` integer NOT NULL,
	`body` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `inbox_item` (
	`id` text PRIMARY KEY,
	`trip_id` text NOT NULL,
	`url` text,
	`title` text,
	`text` text,
	`destination_hint_id` text,
	`converted_idea_id` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT `fk_inbox_item_trip_id_trip_id_fk` FOREIGN KEY (`trip_id`) REFERENCES `trip`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `leg` (
	`id` text PRIMARY KEY,
	`trip_id` text NOT NULL,
	`from_stop_id` text,
	`to_stop_id` text,
	`selected_option_id` text,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT `fk_leg_trip_id_trip_id_fk` FOREIGN KEY (`trip_id`) REFERENCES `trip`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_leg_from_stop_id_stop_id_fk` FOREIGN KEY (`from_stop_id`) REFERENCES `stop`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_leg_to_stop_id_stop_id_fk` FOREIGN KEY (`to_stop_id`) REFERENCES `stop`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `leg_option` (
	`id` text PRIMARY KEY,
	`leg_id` text NOT NULL,
	`title` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`booking_status` text DEFAULT 'idea' NOT NULL,
	`price` integer,
	`currency` text,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT `fk_leg_option_leg_id_leg_id_fk` FOREIGN KEY (`leg_id`) REFERENCES `leg`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `plan_entry` (
	`id` text PRIMARY KEY,
	`trip_id` text NOT NULL,
	`date` text NOT NULL,
	`position` integer NOT NULL,
	`after_block` text,
	`kind` text DEFAULT 'visit' NOT NULL,
	`idea_id` text,
	`note` text,
	`anchor_time` text,
	`duration_min` integer,
	`status` text DEFAULT 'planned' NOT NULL,
	`hop_mode` text,
	`hop_minutes` integer,
	`price` integer,
	`currency` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT `fk_plan_entry_trip_id_trip_id_fk` FOREIGN KEY (`trip_id`) REFERENCES `trip`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_plan_entry_idea_id_idea_id_fk` FOREIGN KEY (`idea_id`) REFERENCES `idea`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `route_cache` (
	`from_key` text NOT NULL,
	`to_key` text NOT NULL,
	`mode` text NOT NULL,
	`minutes` integer NOT NULL,
	`meters` integer,
	`source` text NOT NULL,
	`fetched_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `segment` (
	`id` text PRIMARY KEY,
	`leg_option_id` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`mode` text NOT NULL,
	`carrier` text,
	`number` text,
	`from_name` text NOT NULL,
	`from_code` text,
	`from_lat` real,
	`from_lng` real,
	`to_name` text NOT NULL,
	`to_code` text,
	`to_lat` real,
	`to_lng` real,
	`depart_date` text NOT NULL,
	`depart_time` text NOT NULL,
	`depart_tz` text NOT NULL,
	`arrive_date` text NOT NULL,
	`arrive_time` text NOT NULL,
	`arrive_tz` text NOT NULL,
	`seat` text,
	`coach` text,
	`platform` text,
	`booking_ref` text,
	`stopover_destination_id` text,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT `fk_segment_leg_option_id_leg_option_id_fk` FOREIGN KEY (`leg_option_id`) REFERENCES `leg_option`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `stay` (
	`id` text PRIMARY KEY,
	`stop_id` text NOT NULL,
	`name` text NOT NULL,
	`address` text,
	`place_ref` text,
	`lat` real,
	`lng` real,
	`coords_fetched_at` text,
	`check_in_date` text NOT NULL,
	`check_out_date` text NOT NULL,
	`check_in_time` text,
	`check_out_time` text,
	`booking_status` text DEFAULT 'planned' NOT NULL,
	`price` integer,
	`currency` text,
	`booking_ref` text,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT `fk_stay_stop_id_stop_id_fk` FOREIGN KEY (`stop_id`) REFERENCES `stop`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `stop` (
	`id` text PRIMARY KEY,
	`trip_id` text NOT NULL,
	`destination_id` text NOT NULL,
	`position` integer NOT NULL,
	`arrive_date` text NOT NULL,
	`depart_date` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT `fk_stop_trip_id_trip_id_fk` FOREIGN KEY (`trip_id`) REFERENCES `trip`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_stop_destination_id_destination_id_fk` FOREIGN KEY (`destination_id`) REFERENCES `destination`(`id`) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE TABLE `todo` (
	`id` text PRIMARY KEY,
	`trip_id` text NOT NULL,
	`title` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`link_type` text,
	`link_id` text,
	`due_date` text,
	`due_relative` text,
	`done_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT `fk_todo_trip_id_trip_id_fk` FOREIGN KEY (`trip_id`) REFERENCES `trip`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `trip` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`home_name` text DEFAULT 'Home' NOT NULL,
	`home_time_zone` text DEFAULT 'Europe/Vienna' NOT NULL,
	`day_start` text DEFAULT '09:00' NOT NULL,
	`currency` text DEFAULT 'EUR' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`share_token` text UNIQUE,
	`ics_token` text NOT NULL UNIQUE,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `trip_invite` (
	`id` text PRIMARY KEY,
	`trip_id` text NOT NULL,
	`email` text NOT NULL,
	`invited_by` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT `fk_trip_invite_trip_id_trip_id_fk` FOREIGN KEY (`trip_id`) REFERENCES `trip`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `trip_member` (
	`trip_id` text NOT NULL,
	`user_id` text NOT NULL,
	`role` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT `fk_trip_member_trip_id_trip_id_fk` FOREIGN KEY (`trip_id`) REFERENCES `trip`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `account` (
	`id` text PRIMARY KEY,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` text NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_account_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `jwks` (
	`id` text PRIMARY KEY,
	`public_key` text NOT NULL,
	`private_key` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer,
	`alg` text,
	`crv` text
);
--> statement-breakpoint
CREATE TABLE `oauth_access_token` (
	`id` text PRIMARY KEY,
	`token` text UNIQUE,
	`client_id` text NOT NULL,
	`session_id` text,
	`user_id` text,
	`reference_id` text,
	`authorization_code_id` text,
	`resources` text,
	`requested_user_info_claims` text,
	`refresh_id` text,
	`expires_at` integer,
	`created_at` integer,
	`revoked` integer,
	`confirmation` text,
	`scopes` text NOT NULL,
	CONSTRAINT `fk_oauth_access_token_client_id_oauth_client_client_id_fk` FOREIGN KEY (`client_id`) REFERENCES `oauth_client`(`client_id`) ON DELETE CASCADE,
	CONSTRAINT `fk_oauth_access_token_session_id_session_id_fk` FOREIGN KEY (`session_id`) REFERENCES `session`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_oauth_access_token_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_oauth_access_token_refresh_id_oauth_refresh_token_id_fk` FOREIGN KEY (`refresh_id`) REFERENCES `oauth_refresh_token`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `oauth_client` (
	`id` text PRIMARY KEY,
	`client_id` text NOT NULL UNIQUE,
	`client_secret` text,
	`client_discovery_id` text,
	`disabled` integer DEFAULT false,
	`skip_consent` integer,
	`enable_end_session` integer,
	`subject_type` text,
	`scopes` text,
	`client_credentials_scopes` text,
	`user_id` text,
	`created_at` integer,
	`updated_at` integer,
	`name` text,
	`uri` text,
	`icon` text,
	`contacts` text,
	`tos` text,
	`policy` text,
	`software_id` text,
	`software_version` text,
	`software_statement` text,
	`redirect_uris` text NOT NULL,
	`post_logout_redirect_uris` text,
	`backchannel_logout_uri` text,
	`backchannel_logout_session_required` integer,
	`token_endpoint_auth_method` text,
	`application_type` text,
	`jwks` text,
	`jwks_uri` text,
	`grant_types` text,
	`response_types` text,
	`require_pkce` integer,
	`dpop_bound_access_tokens` integer DEFAULT false,
	`reference_id` text,
	`metadata` text,
	CONSTRAINT `fk_oauth_client_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `oauth_client_assertion` (
	`id` text PRIMARY KEY,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `oauth_client_resource` (
	`id` text PRIMARY KEY,
	`client_id` text NOT NULL,
	`resource_id` text NOT NULL,
	`metadata` text,
	`created_at` integer,
	CONSTRAINT `fk_oauth_client_resource_client_id_oauth_client_client_id_fk` FOREIGN KEY (`client_id`) REFERENCES `oauth_client`(`client_id`) ON DELETE CASCADE,
	CONSTRAINT `fk_oauth_client_resource_resource_id_oauth_resource_identifier_fk` FOREIGN KEY (`resource_id`) REFERENCES `oauth_resource`(`identifier`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `oauth_consent` (
	`id` text PRIMARY KEY,
	`client_id` text NOT NULL,
	`user_id` text,
	`reference_id` text,
	`resources` text,
	`requested_user_info_claims` text,
	`scopes` text NOT NULL,
	`created_at` integer,
	`updated_at` integer,
	CONSTRAINT `fk_oauth_consent_client_id_oauth_client_client_id_fk` FOREIGN KEY (`client_id`) REFERENCES `oauth_client`(`client_id`) ON DELETE CASCADE,
	CONSTRAINT `fk_oauth_consent_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `oauth_refresh_token` (
	`id` text PRIMARY KEY,
	`token` text NOT NULL UNIQUE,
	`client_id` text NOT NULL,
	`session_id` text,
	`user_id` text NOT NULL,
	`reference_id` text,
	`authorization_code_id` text,
	`resources` text,
	`requested_user_info_claims` text,
	`expires_at` integer,
	`created_at` integer,
	`revoked` integer,
	`rotated_at` integer,
	`rotation_replay_response` text,
	`rotation_replay_expires_at` integer,
	`auth_time` integer,
	`confirmation` text,
	`scopes` text NOT NULL,
	CONSTRAINT `fk_oauth_refresh_token_client_id_oauth_client_client_id_fk` FOREIGN KEY (`client_id`) REFERENCES `oauth_client`(`client_id`) ON DELETE CASCADE,
	CONSTRAINT `fk_oauth_refresh_token_session_id_session_id_fk` FOREIGN KEY (`session_id`) REFERENCES `session`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_oauth_refresh_token_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `oauth_resource` (
	`id` text PRIMARY KEY,
	`identifier` text NOT NULL UNIQUE,
	`name` text NOT NULL,
	`access_token_ttl` integer,
	`refresh_token_ttl` integer,
	`signing_algorithm` text,
	`signing_key_id` text,
	`allowed_scopes` text,
	`custom_claims` text,
	`dpop_bound_access_tokens_required` integer DEFAULT false,
	`disabled` integer DEFAULT false,
	`created_at` integer,
	`updated_at` integer,
	`policy_version` integer DEFAULT 1,
	`metadata` text
);
--> statement-breakpoint
CREATE TABLE `passkey` (
	`id` text PRIMARY KEY,
	`name` text,
	`public_key` text NOT NULL,
	`user_id` text NOT NULL,
	`credential_id` text NOT NULL,
	`counter` integer NOT NULL,
	`device_type` text NOT NULL,
	`backed_up` integer NOT NULL,
	`transports` text,
	`created_at` integer,
	`aaguid` text,
	CONSTRAINT `fk_passkey_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `session` (
	`id` text PRIMARY KEY,
	`expires_at` integer NOT NULL,
	`token` text NOT NULL UNIQUE,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`user_id` text NOT NULL,
	CONSTRAINT `fk_session_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `user` (
	`id` text PRIMARY KEY,
	`name` text NOT NULL,
	`email` text NOT NULL UNIQUE,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `verification` (
	`id` text PRIMARY KEY,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `attachment_owner` ON `attachment` (`owner_type`,`owner_id`);--> statement-breakpoint
CREATE INDEX `change_trip` ON `change` (`trip_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `day_plan_trip_date` ON `day_plan` (`trip_id`,`date`);--> statement-breakpoint
CREATE INDEX `destination_trip` ON `destination` (`trip_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `exchange_rate_pk` ON `exchange_rate` (`date`,`currency`);--> statement-breakpoint
CREATE INDEX `idea_destination` ON `idea` (`destination_id`);--> statement-breakpoint
CREATE INDEX `inbox_trip` ON `inbox_item` (`trip_id`);--> statement-breakpoint
CREATE INDEX `leg_trip` ON `leg` (`trip_id`);--> statement-breakpoint
CREATE INDEX `leg_option_leg` ON `leg_option` (`leg_id`);--> statement-breakpoint
CREATE INDEX `plan_entry_day` ON `plan_entry` (`trip_id`,`date`,`position`);--> statement-breakpoint
CREATE INDEX `plan_entry_idea` ON `plan_entry` (`idea_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `route_cache_pk` ON `route_cache` (`from_key`,`to_key`,`mode`);--> statement-breakpoint
CREATE INDEX `segment_option` ON `segment` (`leg_option_id`);--> statement-breakpoint
CREATE INDEX `stay_stop` ON `stay` (`stop_id`);--> statement-breakpoint
CREATE INDEX `stop_trip` ON `stop` (`trip_id`,`position`);--> statement-breakpoint
CREATE INDEX `todo_trip` ON `todo` (`trip_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `trip_invite_email` ON `trip_invite` (`trip_id`,`email`);--> statement-breakpoint
CREATE INDEX `trip_invite_by_email` ON `trip_invite` (`email`);--> statement-breakpoint
CREATE UNIQUE INDEX `trip_member_pk` ON `trip_member` (`trip_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `trip_member_user` ON `trip_member` (`user_id`);--> statement-breakpoint
CREATE INDEX `account_user` ON `account` (`user_id`);--> statement-breakpoint
CREATE INDEX `oauth_access_token_client` ON `oauth_access_token` (`client_id`);--> statement-breakpoint
CREATE INDEX `oauth_access_token_session` ON `oauth_access_token` (`session_id`);--> statement-breakpoint
CREATE INDEX `oauth_access_token_user` ON `oauth_access_token` (`user_id`);--> statement-breakpoint
CREATE INDEX `oauth_access_token_code` ON `oauth_access_token` (`authorization_code_id`);--> statement-breakpoint
CREATE INDEX `oauth_access_token_refresh` ON `oauth_access_token` (`refresh_id`);--> statement-breakpoint
CREATE INDEX `oauth_client_user` ON `oauth_client` (`user_id`);--> statement-breakpoint
CREATE INDEX `oauth_client_resource_client` ON `oauth_client_resource` (`client_id`);--> statement-breakpoint
CREATE INDEX `oauth_client_resource_resource` ON `oauth_client_resource` (`resource_id`);--> statement-breakpoint
CREATE INDEX `oauth_consent_client` ON `oauth_consent` (`client_id`);--> statement-breakpoint
CREATE INDEX `oauth_consent_user` ON `oauth_consent` (`user_id`);--> statement-breakpoint
CREATE INDEX `oauth_refresh_token_client` ON `oauth_refresh_token` (`client_id`);--> statement-breakpoint
CREATE INDEX `oauth_refresh_token_session` ON `oauth_refresh_token` (`session_id`);--> statement-breakpoint
CREATE INDEX `oauth_refresh_token_user` ON `oauth_refresh_token` (`user_id`);--> statement-breakpoint
CREATE INDEX `oauth_refresh_token_code` ON `oauth_refresh_token` (`authorization_code_id`);--> statement-breakpoint
CREATE INDEX `passkey_user` ON `passkey` (`user_id`);--> statement-breakpoint
CREATE INDEX `passkey_credential` ON `passkey` (`credential_id`);--> statement-breakpoint
CREATE INDEX `session_user` ON `session` (`user_id`);--> statement-breakpoint
CREATE INDEX `verification_identifier` ON `verification` (`identifier`);