CREATE TABLE `checkup_reports` (
	`id` text PRIMARY KEY NOT NULL,
	`token` text NOT NULL,
	`email` text NOT NULL,
	`lang` text NOT NULL,
	`course_name` text,
	`stakes` text DEFAULT 'routine' NOT NULL,
	`q1` integer NOT NULL,
	`q2` integer NOT NULL,
	`q3` integer NOT NULL,
	`q4` integer NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `checkup_reports_token_unique` ON `checkup_reports` (`token`);--> statement-breakpoint
CREATE INDEX `checkup_reports_email_created` ON `checkup_reports` (`email`,`created_at`);