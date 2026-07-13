import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const learningProfiles = sqliteTable("learning_profiles", {
  githubUserId: text("github_user_id").primaryKey(),
  githubLogin: text("github_login").notNull(),
  profileJson: text("profile_json").notNull(),
  version: integer("version").notNull().default(1),
  updatedAt: text("updated_at").notNull(),
});
