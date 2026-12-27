CREATE TABLE `map_email_blocks` (
	`email_key` text PRIMARY KEY NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `map_emails` (
	`id` text PRIMARY KEY NOT NULL,
	`token` text,
	`email` text,
	`email_key` text,
	`ip_key` text,
	`lang` text NOT NULL,
	`topic` text,
	`step` text,
	`reminder` text NOT NULL,
	`remind_at` text,
	`answer` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `map_emails_token_unique` ON `map_emails` (`token`);--> statement-breakpoint
CREATE INDEX `map_emails_reminder` ON `map_emails` (`reminder`,`remind_at`);--> statement-breakpoint
CREATE INDEX `map_emails_created` ON `map_emails` (`created_at`);