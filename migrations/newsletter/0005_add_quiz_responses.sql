CREATE TABLE IF NOT EXISTS `quiz_responses` (
	`id` text PRIMARY KEY NOT NULL,
	`quiz` text NOT NULL,
	`nickname` text,
	`q1` text NOT NULL,
	`q2` text NOT NULL,
	`q3` text NOT NULL,
	`q4` text NOT NULL,
	`q5` text NOT NULL,
	`q6` integer,
	`mode` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `quiz_responses_quiz_created` ON `quiz_responses` (`quiz`,`created_at`);