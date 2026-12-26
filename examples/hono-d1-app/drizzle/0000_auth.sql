CREATE TABLE `account` (
	`id` text PRIMARY KEY NOT NULL,
	`userId` text NOT NULL,
	`providerId` text NOT NULL,
	`accountId` text NOT NULL,
	`passwordHash` text,
	`passwordHistory` text,
	`accessToken` text,
	`refreshToken` text,
	`idToken` text,
	`accessTokenExpiresAt` text,
	`refreshTokenExpiresAt` text,
	`scope` text,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `account_providerId_accountId_key` ON `account` (`providerId`,`accountId`);--> statement-breakpoint
CREATE INDEX `account_userId_idx` ON `account` (`userId`);--> statement-breakpoint
CREATE TABLE `auditEvent` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`userId` text,
	`actorId` text,
	`sessionId` text,
	`ipAddress` text,
	`userAgent` text,
	`detail` text,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	`expiresAt` text NOT NULL,
	`hash` text,
	`prevHash` text,
	`prevExpiresAt` text,
	`piiDigest` text,
	`nonce` text,
	`erasedFields` text,
	`erasedAt` text,
	`erasureHash` text
);
--> statement-breakpoint
CREATE INDEX `auditEvent_type_idx` ON `auditEvent` (`type`);--> statement-breakpoint
CREATE INDEX `auditEvent_actorId_idx` ON `auditEvent` (`actorId`);--> statement-breakpoint
CREATE INDEX `auditEvent_createdAt_idx` ON `auditEvent` (`createdAt`);--> statement-breakpoint
CREATE INDEX `auditEvent_expiresAt_idx` ON `auditEvent` (`expiresAt`);--> statement-breakpoint
CREATE INDEX `auditEvent_hash_idx` ON `auditEvent` (`hash`);--> statement-breakpoint
CREATE INDEX `auditEvent_userId_createdAt_idx` ON `auditEvent` (`userId`,`createdAt`);--> statement-breakpoint
CREATE TABLE `auditHead` (
	`id` text PRIMARY KEY NOT NULL,
	`chain` text NOT NULL,
	`owner` text NOT NULL,
	`hash` text NOT NULL,
	`hashExpiresAt` text NOT NULL,
	`signature` text NOT NULL,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `auditHead_chain_unique` ON `auditHead` (`chain`);--> statement-breakpoint
CREATE INDEX `auditHead_updatedAt_idx` ON `auditHead` (`updatedAt`);--> statement-breakpoint
CREATE TABLE `rateLimit` (
	`id` text PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`count` real NOT NULL,
	`resetAt` real NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rateLimit_key_unique` ON `rateLimit` (`key`);--> statement-breakpoint
CREATE INDEX `rateLimit_resetAt_idx` ON `rateLimit` (`resetAt`);--> statement-breakpoint
CREATE TABLE `session` (
	`id` text PRIMARY KEY NOT NULL,
	`userId` text NOT NULL,
	`tokenHash` text NOT NULL,
	`expiresAt` text NOT NULL,
	`ipAddress` text,
	`userAgent` text,
	`fixedExpiry` integer,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `session_tokenHash_unique` ON `session` (`tokenHash`);--> statement-breakpoint
CREATE INDEX `session_userId_idx` ON `session` (`userId`);--> statement-breakpoint
CREATE INDEX `session_expiresAt_idx` ON `session` (`expiresAt`);--> statement-breakpoint
CREATE TABLE `user` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`emailVerified` integer NOT NULL,
	`image` text,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL,
	`company` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_email_unique` ON `user` (`email`);--> statement-breakpoint
CREATE TABLE `verification` (
	`id` text PRIMARY KEY NOT NULL,
	`identifier` text NOT NULL,
	`valueHash` text NOT NULL,
	`expiresAt` text NOT NULL,
	`createdAt` text NOT NULL,
	`updatedAt` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `verification_valueHash_unique` ON `verification` (`valueHash`);--> statement-breakpoint
CREATE INDEX `verification_identifier_idx` ON `verification` (`identifier`);--> statement-breakpoint
CREATE INDEX `verification_expiresAt_idx` ON `verification` (`expiresAt`);