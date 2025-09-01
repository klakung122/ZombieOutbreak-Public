-- MySQL dump 10.13  Distrib 8.0.19, for Win64 (x86_64)
--
-- Host: localhost    Database: zombie
-- ------------------------------------------------------
-- Server version	8.4.5

/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!50503 SET NAMES utf8mb4 */;
/*!40103 SET @OLD_TIME_ZONE=@@TIME_ZONE */;
/*!40103 SET TIME_ZONE='+00:00' */;
/*!40014 SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0 */;
/*!40014 SET @OLD_FOREIGN_KEY_CHECKS=@@FOREIGN_KEY_CHECKS, FOREIGN_KEY_CHECKS=0 */;
/*!40101 SET @OLD_SQL_MODE=@@SQL_MODE, SQL_MODE='NO_AUTO_VALUE_ON_ZERO' */;
/*!40111 SET @OLD_SQL_NOTES=@@SQL_NOTES, SQL_NOTES=0 */;

--
-- Table structure for table `action_results`
--

DROP TABLE IF EXISTS `action_results`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `action_results` (
  `id` int NOT NULL AUTO_INCREMENT,
  `action_id` int NOT NULL,
  `result` enum('SUCCESS','FAIL','BLOCKED','IMMUNE') NOT NULL,
  `notes` varchar(255) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `action_id` (`action_id`),
  CONSTRAINT `fk_ar_action` FOREIGN KEY (`action_id`) REFERENCES `actions` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=109 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `action_results`
--

LOCK TABLES `action_results` WRITE;
/*!40000 ALTER TABLE `action_results` DISABLE KEYS */;
/*!40000 ALTER TABLE `action_results` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `actions`
--

DROP TABLE IF EXISTS `actions`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `actions` (
  `id` int NOT NULL AUTO_INCREMENT,
  `game_id` int NOT NULL,
  `phase_id` int NOT NULL,
  `actor_player_id` int NOT NULL,
  `target_player_id` int DEFAULT NULL,
  `action_type` enum('BITE','PROTECT','JAIL','INSPECT','SHOOT') NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_actor_phase_type` (`phase_id`,`actor_player_id`,`action_type`),
  KEY `fk_act_game` (`game_id`),
  KEY `fk_act_actor` (`actor_player_id`),
  KEY `fk_act_target` (`target_player_id`),
  CONSTRAINT `fk_act_actor` FOREIGN KEY (`actor_player_id`) REFERENCES `game_players` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_act_game` FOREIGN KEY (`game_id`) REFERENCES `games` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_act_phase` FOREIGN KEY (`phase_id`) REFERENCES `phases` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_act_target` FOREIGN KEY (`target_player_id`) REFERENCES `game_players` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB AUTO_INCREMENT=413 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `actions`
--

LOCK TABLES `actions` WRITE;
/*!40000 ALTER TABLE `actions` DISABLE KEYS */;
/*!40000 ALTER TABLE `actions` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `game_modes`
--

DROP TABLE IF EXISTS `game_modes`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `game_modes` (
  `id` int NOT NULL AUTO_INCREMENT,
  `code` varchar(64) NOT NULL,
  `name_th` varchar(128) NOT NULL,
  `description` text,
  PRIMARY KEY (`id`),
  UNIQUE KEY `code` (`code`)
) ENGINE=InnoDB AUTO_INCREMENT=4 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `game_modes`
--

LOCK TABLES `game_modes` WRITE;
/*!40000 ALTER TABLE `game_modes` DISABLE KEYS */;
INSERT INTO `game_modes` VALUES (1,'CLASSIC','Classic','มาตรฐานสมดุล'),(2,'HARDCORE','Hardcore','โดนกัดแล้วตายทันที');
/*!40000 ALTER TABLE `game_modes` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `game_players`
--

DROP TABLE IF EXISTS `game_players`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `game_players` (
  `id` int NOT NULL AUTO_INCREMENT,
  `game_id` int NOT NULL,
  `player_name` varchar(64) NOT NULL,
  `role_id` int DEFAULT NULL,
  `is_alive` tinyint(1) NOT NULL DEFAULT '1',
  `is_ready` tinyint(1) NOT NULL DEFAULT '0',
  `is_host` tinyint(1) DEFAULT NULL,
  `bullets_remaining` int NOT NULL DEFAULT '0',
  `inspector_is_good` tinyint(1) NOT NULL DEFAULT '1',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_game_player_name` (`game_id`,`player_name`),
  UNIQUE KEY `uq_gp_host_per_game` (`game_id`,`is_host`),
  KEY `fk_gp_role` (`role_id`),
  KEY `idx_gp_game_ready` (`game_id`,`is_ready`),
  KEY `idx_gp_inspector` (`game_id`,`inspector_is_good`),
  CONSTRAINT `fk_gp_game` FOREIGN KEY (`game_id`) REFERENCES `games` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_gp_role` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=1576 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `game_players`
--

LOCK TABLES `game_players` WRITE;
/*!40000 ALTER TABLE `game_players` DISABLE KEYS */;
/*!40000 ALTER TABLE `game_players` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `game_role_allocations`
--

DROP TABLE IF EXISTS `game_role_allocations`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `game_role_allocations` (
  `id` int NOT NULL AUTO_INCREMENT,
  `game_id` int NOT NULL,
  `role_id` int NOT NULL,
  `allocated_count` int NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `fk_gra_game` (`game_id`),
  KEY `fk_gra_role` (`role_id`),
  CONSTRAINT `fk_gra_game` FOREIGN KEY (`game_id`) REFERENCES `games` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_gra_role` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=988 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `game_role_allocations`
--

LOCK TABLES `game_role_allocations` WRITE;
/*!40000 ALTER TABLE `game_role_allocations` DISABLE KEYS */;
/*!40000 ALTER TABLE `game_role_allocations` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `games`
--

DROP TABLE IF EXISTS `games`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `games` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(128) NOT NULL,
  `status` enum('lobby','pending','game','ended') CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL DEFAULT 'lobby',
  `current_day` int NOT NULL DEFAULT '1',
  `current_phase` enum('night','day') CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL DEFAULT 'day',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `expires_at` datetime DEFAULT NULL,
  `mode_id` int DEFAULT NULL,
  `infection_mode_id` int DEFAULT '1',
  `infection_percent` tinyint unsigned DEFAULT '100',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_games_name` (`name`),
  KEY `fk_games_mode` (`mode_id`),
  KEY `idx_games_expires_at` (`expires_at`),
  CONSTRAINT `fk_games_mode` FOREIGN KEY (`mode_id`) REFERENCES `game_modes` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB AUTO_INCREMENT=299 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `games`
--

LOCK TABLES `games` WRITE;
/*!40000 ALTER TABLE `games` DISABLE KEYS */;
/*!40000 ALTER TABLE `games` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `phases`
--

DROP TABLE IF EXISTS `phases`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `phases` (
  `id` int NOT NULL AUTO_INCREMENT,
  `game_id` int NOT NULL,
  `day_number` int NOT NULL,
  `phase` enum('night','day') NOT NULL,
  `started_at` timestamp NULL DEFAULT NULL,
  `ended_at` timestamp NULL DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_game_day_phase` (`game_id`,`day_number`,`phase`),
  CONSTRAINT `fk_ph_game` FOREIGN KEY (`game_id`) REFERENCES `games` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB AUTO_INCREMENT=1073 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `phases`
--

LOCK TABLES `phases` WRITE;
/*!40000 ALTER TABLE `phases` DISABLE KEYS */;
/*!40000 ALTER TABLE `phases` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `roles`
--

DROP TABLE IF EXISTS `roles`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `roles` (
  `id` int NOT NULL AUTO_INCREMENT,
  `code` varchar(32) NOT NULL,
  `name_th` varchar(64) NOT NULL,
  `team_id` int NOT NULL,
  `is_zombie` tinyint(1) NOT NULL DEFAULT '0',
  `is_immune_infection` tinyint(1) NOT NULL DEFAULT '0',
  `undetectable_as_human` tinyint(1) NOT NULL DEFAULT '0',
  `can_bite` tinyint(1) NOT NULL DEFAULT '0',
  `can_protect` tinyint(1) NOT NULL DEFAULT '0',
  `can_jail` tinyint(1) NOT NULL DEFAULT '0',
  `can_inspect` tinyint(1) NOT NULL DEFAULT '0',
  `can_shoot` tinyint(1) NOT NULL DEFAULT '0',
  `description` text,
  PRIMARY KEY (`id`),
  UNIQUE KEY `code` (`code`),
  KEY `fk_roles_team` (`team_id`),
  CONSTRAINT `fk_roles_team` FOREIGN KEY (`team_id`) REFERENCES `teams` (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=10 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `roles`
--

LOCK TABLES `roles` WRITE;
/*!40000 ALTER TABLE `roles` DISABLE KEYS */;
INSERT INTO `roles` VALUES (1,'ALPHA','Alpha Zombie',1,1,0,0,1,0,0,0,0,'กัดได้คืนละ 1'),(2,'INFECTED','Infected Zombie',1,1,0,0,0,0,0,0,0,'โดนกัดแล้วกลายเป็น'),(3,'CARRIER','Carrier',1,1,0,1,0,0,0,0,0,'พาหะ ตรวจไม่เจอโดย Inspector'),(4,'HUMAN','Human',2,0,0,0,0,0,0,0,0,'ชาวบ้านธรรมดา'),(5,'DOCTOR','Doctor',2,0,1,0,0,1,0,0,0,'ป้องกัน 1 คน/คืน ห้ามซ้ำจากคืนที่แล้ว'),(6,'POLICE','Police',2,0,0,0,0,0,1,0,0,'กัก 1 คน/คืน ห้ามซ้ำจากคืนที่แล้ว'),(7,'HUNTER','Hunter',2,0,0,0,0,0,0,0,1,'ยิงได้ 1 ครั้ง'),(8,'INSPECTOR','Inspector',2,0,0,0,0,0,0,1,0,'ตรวจ 1 คน/คืน (Carrier โชว์เป็น Human)'),(9,'MADMAN','Madman',3,0,0,0,0,0,0,0,0,'โดนโหวตออก = ชนะเดี่ยว');
/*!40000 ALTER TABLE `roles` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `teams`
--

DROP TABLE IF EXISTS `teams`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `teams` (
  `id` int NOT NULL AUTO_INCREMENT,
  `code` varchar(32) NOT NULL,
  `name_th` varchar(64) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `code` (`code`)
) ENGINE=InnoDB AUTO_INCREMENT=4 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `teams`
--

LOCK TABLES `teams` WRITE;
/*!40000 ALTER TABLE `teams` DISABLE KEYS */;
INSERT INTO `teams` VALUES (1,'ZOMBIE','ซอมบี้'),(2,'HUMAN','มนุษย์'),(3,'NEUTRAL','กึ่งกลาง');
/*!40000 ALTER TABLE `teams` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `vote_results`
--

DROP TABLE IF EXISTS `vote_results`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `vote_results` (
  `id` int NOT NULL AUTO_INCREMENT,
  `game_id` int NOT NULL,
  `phase_id` int NOT NULL,
  `target_player_id` int DEFAULT NULL,
  `votes` int NOT NULL,
  `is_winner` tinyint(1) NOT NULL DEFAULT '0',
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_vote_results` (`phase_id`,`target_player_id`),
  KEY `idx_vr_phase` (`phase_id`),
  KEY `fk_vr_game` (`game_id`),
  KEY `fk_vr_target` (`target_player_id`),
  CONSTRAINT `fk_vr_game` FOREIGN KEY (`game_id`) REFERENCES `games` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_vr_phase` FOREIGN KEY (`phase_id`) REFERENCES `phases` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_vr_target` FOREIGN KEY (`target_player_id`) REFERENCES `game_players` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB AUTO_INCREMENT=426 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `vote_results`
--

LOCK TABLES `vote_results` WRITE;
/*!40000 ALTER TABLE `vote_results` DISABLE KEYS */;
/*!40000 ALTER TABLE `vote_results` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Table structure for table `votes`
--

DROP TABLE IF EXISTS `votes`;
/*!40101 SET @saved_cs_client     = @@character_set_client */;
/*!50503 SET character_set_client = utf8mb4 */;
CREATE TABLE `votes` (
  `id` int NOT NULL AUTO_INCREMENT,
  `game_id` int NOT NULL,
  `phase_id` int NOT NULL,
  `actor_player_id` int NOT NULL,
  `target_player_id` int DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_vote_once` (`phase_id`,`actor_player_id`),
  KEY `idx_votes_phase` (`phase_id`),
  KEY `fk_votes_game` (`game_id`),
  KEY `fk_votes_actor` (`actor_player_id`),
  KEY `fk_votes_target` (`target_player_id`),
  CONSTRAINT `fk_votes_actor` FOREIGN KEY (`actor_player_id`) REFERENCES `game_players` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_votes_game` FOREIGN KEY (`game_id`) REFERENCES `games` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_votes_phase` FOREIGN KEY (`phase_id`) REFERENCES `phases` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_votes_target` FOREIGN KEY (`target_player_id`) REFERENCES `game_players` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB AUTO_INCREMENT=3541 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
/*!40101 SET character_set_client = @saved_cs_client */;

--
-- Dumping data for table `votes`
--

LOCK TABLES `votes` WRITE;
/*!40000 ALTER TABLE `votes` DISABLE KEYS */;
/*!40000 ALTER TABLE `votes` ENABLE KEYS */;
UNLOCK TABLES;

--
-- Dumping routines for database 'zombie'
--
/*!40103 SET TIME_ZONE=@OLD_TIME_ZONE */;

/*!40101 SET SQL_MODE=@OLD_SQL_MODE */;
/*!40014 SET FOREIGN_KEY_CHECKS=@OLD_FOREIGN_KEY_CHECKS */;
/*!40014 SET UNIQUE_CHECKS=@OLD_UNIQUE_CHECKS */;
/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
/*!40111 SET SQL_NOTES=@OLD_SQL_NOTES */;

-- Dump completed on 2025-09-01 17:49:30
