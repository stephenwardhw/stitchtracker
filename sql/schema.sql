CREATE DATABASE IF NOT EXISTS `rowline`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE `rowline`;

CREATE TABLE IF NOT EXISTS `users` (
  `id` VARCHAR(64) NOT NULL PRIMARY KEY,
  `username` VARCHAR(64) NOT NULL UNIQUE,
  `display_name` VARCHAR(128) NOT NULL,
  `role` ENUM('admin', 'user') NOT NULL DEFAULT 'user',
  `password_hash` VARCHAR(255) NOT NULL,
  `token_version` INT NOT NULL DEFAULT 0,
  `reset_token_hash` VARCHAR(128) NULL,
  `reset_token_expires_at` BIGINT NULL,
  `last_active_pattern_id` VARCHAR(80) NULL,
  `last_active_project_id` VARCHAR(80) NULL,
  `pinned_pattern_ids` JSON NULL,
  `preferences_json` JSON NULL,
  `created_at` BIGINT NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `user_sessions` (
  `token_hash` CHAR(64) NOT NULL PRIMARY KEY,
  `user_id` VARCHAR(64) NOT NULL,
  `token_version` INT NOT NULL DEFAULT 0,
  `expires_at` BIGINT NOT NULL,
  `created_at` BIGINT NOT NULL,
  INDEX `idx_user_sessions_user` (`user_id`),
  INDEX `idx_user_sessions_expires` (`expires_at`),
  CONSTRAINT `fk_user_sessions_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `patterns` (
  `id` VARCHAR(80) NOT NULL PRIMARY KEY,
  `owner_id` VARCHAR(64) NOT NULL,
  `name` VARCHAR(255) NOT NULL,
  `source_type` ENUM('pdf', 'image') NOT NULL,
  `mime_type` VARCHAR(128) NOT NULL,
  `page_count` INT NOT NULL DEFAULT 1,
  `thumbnail_data_url` MEDIUMTEXT NULL,
  `grid_data_json` LONGTEXT NULL,
  `is_public` TINYINT(1) NOT NULL DEFAULT 0,
  `is_sample` TINYINT(1) NOT NULL DEFAULT 0,
  `created_at` BIGINT NOT NULL,
  `updated_at` BIGINT NOT NULL,
  INDEX `idx_patterns_owner` (`owner_id`),
  INDEX `idx_patterns_public` (`is_public`),
  CONSTRAINT `fk_patterns_owner`
    FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `pattern_files` (
  `pattern_id` VARCHAR(80) NOT NULL PRIMARY KEY,
  `file_data` LONGBLOB NOT NULL,
  CONSTRAINT `fk_pattern_files_pattern`
    FOREIGN KEY (`pattern_id`) REFERENCES `patterns` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `pattern_shares` (
  `pattern_id` VARCHAR(80) NOT NULL,
  `user_id` VARCHAR(64) NOT NULL,
  PRIMARY KEY (`pattern_id`, `user_id`),
  INDEX `idx_pattern_shares_user` (`user_id`),
  CONSTRAINT `fk_pattern_shares_pattern`
    FOREIGN KEY (`pattern_id`) REFERENCES `patterns` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_pattern_shares_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `user_pattern_states` (
  `user_id` VARCHAR(64) NOT NULL,
  `pattern_id` VARCHAR(80) NOT NULL,
  `current_page` INT NOT NULL DEFAULT 1,
  `cursor_json` JSON NOT NULL,
  `counters_json` JSON NOT NULL,
  `notes_json` JSON NOT NULL,
  `updated_at` BIGINT NOT NULL,
  `last_accessed_at` BIGINT NULL,
  PRIMARY KEY (`user_id`, `pattern_id`),
  CONSTRAINT `fk_ups_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_ups_pattern`
    FOREIGN KEY (`pattern_id`) REFERENCES `patterns` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `library_folders` (
  `id` VARCHAR(80) NOT NULL PRIMARY KEY,
  `user_id` VARCHAR(64) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `parent_id` VARCHAR(80) NULL,
  `created_at` BIGINT NOT NULL,
  `updated_at` BIGINT NOT NULL,
  INDEX `idx_library_folders_user` (`user_id`),
  INDEX `idx_library_folders_parent` (`parent_id`),
  CONSTRAINT `fk_library_folders_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_library_folders_parent`
    FOREIGN KEY (`parent_id`) REFERENCES `library_folders` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `user_pattern_folders` (
  `user_id` VARCHAR(64) NOT NULL,
  `pattern_id` VARCHAR(80) NOT NULL,
  `folder_id` VARCHAR(80) NOT NULL,
  PRIMARY KEY (`user_id`, `pattern_id`),
  INDEX `idx_upf_folder` (`folder_id`),
  CONSTRAINT `fk_upf_user`
    FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_upf_pattern`
    FOREIGN KEY (`pattern_id`) REFERENCES `patterns` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_upf_folder`
    FOREIGN KEY (`folder_id`) REFERENCES `library_folders` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `knitting_projects` (
  `id` VARCHAR(80) NOT NULL PRIMARY KEY,
  `owner_id` VARCHAR(64) NOT NULL,
  `name` VARCHAR(255) NOT NULL,
  `pattern_ids_json` JSON NOT NULL,
  `active_pattern_id` VARCHAR(80) NULL,
  `pinned_pattern_ids_json` JSON NOT NULL,
  `pattern_states_json` LONGTEXT NOT NULL,
  `created_at` BIGINT NOT NULL,
  `updated_at` BIGINT NOT NULL,
  INDEX `idx_kp_owner` (`owner_id`),
  CONSTRAINT `fk_kp_owner`
    FOREIGN KEY (`owner_id`) REFERENCES `users` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
