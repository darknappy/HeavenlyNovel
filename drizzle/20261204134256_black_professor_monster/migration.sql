CREATE TABLE `Audiobook` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`novelId` integer,
	`chapterId` integer,
	`title` text NOT NULL,
	`filePath` text NOT NULL,
	`duration` integer,
	`position` integer DEFAULT 0,
	`importedAt` text
);
--> statement-breakpoint
CREATE TABLE `ChapterTranslation` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`chapterId` integer NOT NULL,
	`targetLanguage` text NOT NULL,
	`provider` text NOT NULL,
	`content` text NOT NULL,
	`createdAt` text,
	`updatedAt` text
);
--> statement-breakpoint
CREATE TABLE `Glossary` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`novelId` integer NOT NULL,
	`source` text NOT NULL,
	`target` text NOT NULL,
	`type` text DEFAULT 'name',
	`notes` text,
	`createdAt` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `chapter_translation_unique` ON `ChapterTranslation` (`chapterId`,`targetLanguage`,`provider`);