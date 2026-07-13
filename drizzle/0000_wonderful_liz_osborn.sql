CREATE TABLE `learning_profiles` (
	`github_user_id` text PRIMARY KEY NOT NULL,
	`github_login` text NOT NULL,
	`profile_json` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`updated_at` text NOT NULL
);
