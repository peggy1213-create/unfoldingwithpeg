CREATE TABLE `inquiries` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`organization` text,
	`topic` text NOT NULL,
	`message` text NOT NULL,
	`lang` text NOT NULL,
	`notified` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `inquiries_created` ON `inquiries` (`created_at`);