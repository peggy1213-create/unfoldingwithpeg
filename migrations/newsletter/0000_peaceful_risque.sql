CREATE TABLE `campaigns` (
	`id` text PRIMARY KEY NOT NULL,
	`translation_key` text NOT NULL,
	`collection` text DEFAULT 'posts' NOT NULL,
	`subject_zh` text,
	`subject_en` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`scheduled_at` text,
	`target_tiers` text,
	`sent_at` text,
	`stats_json` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`campaign_id` text NOT NULL,
	`subscriber_id` text NOT NULL,
	`lang` text NOT NULL,
	`ses_message_id` text,
	`status` text DEFAULT 'queued' NOT NULL,
	`error` text,
	`sent_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`subscriber_id`) REFERENCES `subscribers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `deliveries_campaign_subscriber` ON `deliveries` (`campaign_id`,`subscriber_id`);--> statement-breakpoint
CREATE INDEX `deliveries_campaign_status` ON `deliveries` (`campaign_id`,`status`);--> statement-breakpoint
CREATE TABLE `email_events` (
	`id` text PRIMARY KEY NOT NULL,
	`ses_message_id` text,
	`type` text NOT NULL,
	`payload_json` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `subscribers` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`lang` text DEFAULT 'zh-TW' NOT NULL,
	`lang_source` text DEFAULT 'default' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`source` text,
	`confirm_token` text,
	`confirmed_at` text,
	`unsubscribe_token` text NOT NULL,
	`consent_source` text DEFAULT 'form' NOT NULL,
	`consent_at` text,
	`warmup_tier` integer DEFAULT 1 NOT NULL,
	`imported_at` text,
	`ip_hash` text,
	`user_agent` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `subscribers_email_unique` ON `subscribers` (`email`);--> statement-breakpoint
CREATE UNIQUE INDEX `subscribers_unsubscribe_token_unique` ON `subscribers` (`unsubscribe_token`);--> statement-breakpoint
CREATE INDEX `subscribers_status_lang_tier` ON `subscribers` (`status`,`lang`,`warmup_tier`);--> statement-breakpoint
CREATE INDEX `subscribers_confirm_token` ON `subscribers` (`confirm_token`);