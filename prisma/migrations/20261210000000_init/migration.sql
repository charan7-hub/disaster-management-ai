-- RESQNET AI Initial Migration (TiDB Cloud Starter / MySQL-compatible)

CREATE TABLE `users` (
  `id` VARCHAR(191) NOT NULL,
  `name` VARCHAR(120) NOT NULL,
  `email` VARCHAR(191) NOT NULL,
  `passwordHash` VARCHAR(255) NOT NULL,
  `role` ENUM('ADMIN', 'DISASTER_COORDINATOR', 'WAREHOUSE_MANAGER', 'FLEET_MANAGER', 'FIELD_OPERATOR') NOT NULL DEFAULT 'FIELD_OPERATOR',
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `users_email_key`(`email`),
  INDEX `users_role_idx`(`role`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `disaster_events` (
  `id` VARCHAR(191) NOT NULL,
  `name` VARCHAR(180) NOT NULL,
  `disasterType` VARCHAR(80) NOT NULL,
  `description` TEXT NOT NULL,
  `severity` ENUM('LOW', 'MODERATE', 'HIGH', 'CRITICAL') NOT NULL DEFAULT 'HIGH',
  `status` VARCHAR(40) NOT NULL DEFAULT 'ACTIVE',
  `latitude` DOUBLE NOT NULL,
  `longitude` DOUBLE NOT NULL,
  `affectedRadius` DOUBLE NOT NULL DEFAULT 15,
  `isDemo` BOOLEAN NOT NULL DEFAULT false,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `disaster_events_status_severity_idx`(`status`, `severity`),
  INDEX `disaster_events_latitude_longitude_idx`(`latitude`, `longitude`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `affected_areas` (
  `id` VARCHAR(191) NOT NULL,
  `disasterId` VARCHAR(191) NOT NULL,
  `areaName` VARCHAR(160) NOT NULL,
  `population` INTEGER NOT NULL,
  `priority` ENUM('CRITICAL', 'HIGH', 'MEDIUM', 'LOW') NOT NULL DEFAULT 'HIGH',
  `latitude` DOUBLE NOT NULL,
  `longitude` DOUBLE NOT NULL,
  `isDemo` BOOLEAN NOT NULL DEFAULT false,
  `reportedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `affected_areas_disasterId_idx`(`disasterId`),
  INDEX `affected_areas_priority_idx`(`priority`),
  PRIMARY KEY (`id`),
  CONSTRAINT `affected_areas_disasterId_fkey` FOREIGN KEY (`disasterId`) REFERENCES `disaster_events`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `relief_requests` (
  `id` VARCHAR(191) NOT NULL,
  `disasterId` VARCHAR(191) NOT NULL,
  `areaId` VARCHAR(191) NOT NULL,
  `requestedBy` VARCHAR(191) NULL,
  `requestedSupplies` TEXT NOT NULL,
  `affectedPopulation` INTEGER NOT NULL DEFAULT 0,
  `priority` ENUM('CRITICAL', 'HIGH', 'MEDIUM', 'LOW') NOT NULL DEFAULT 'HIGH',
  `status` ENUM('PENDING', 'ANALYSING', 'PROPOSED', 'APPROVED', 'REJECTED', 'COMPLETED') NOT NULL DEFAULT 'PENDING',
  `notes` TEXT NULL,
  `isDemo` BOOLEAN NOT NULL DEFAULT false,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `relief_requests_disasterId_status_idx`(`disasterId`, `status`),
  INDEX `relief_requests_areaId_idx`(`areaId`),
  INDEX `relief_requests_priority_status_idx`(`priority`, `status`),
  PRIMARY KEY (`id`),
  CONSTRAINT `relief_requests_disasterId_fkey` FOREIGN KEY (`disasterId`) REFERENCES `disaster_events`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `relief_requests_areaId_fkey` FOREIGN KEY (`areaId`) REFERENCES `affected_areas`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `relief_requests_requestedBy_fkey` FOREIGN KEY (`requestedBy`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `warehouses` (
  `id` VARCHAR(191) NOT NULL,
  `name` VARCHAR(160) NOT NULL,
  `address` VARCHAR(255) NOT NULL,
  `latitude` DOUBLE NOT NULL,
  `longitude` DOUBLE NOT NULL,
  `status` VARCHAR(40) NOT NULL DEFAULT 'OPERATIONAL',
  `isDemo` BOOLEAN NOT NULL DEFAULT false,
  INDEX `warehouses_status_idx`(`status`),
  INDEX `warehouses_latitude_longitude_idx`(`latitude`, `longitude`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `inventory` (
  `id` VARCHAR(191) NOT NULL,
  `warehouseId` VARCHAR(191) NOT NULL,
  `supplyName` VARCHAR(140) NOT NULL,
  `category` VARCHAR(80) NOT NULL,
  `quantityAvailable` INTEGER NOT NULL DEFAULT 0,
  `quantityReserved` INTEGER NOT NULL DEFAULT 0,
  `unit` VARCHAR(40) NOT NULL,
  `minimumStock` INTEGER NOT NULL DEFAULT 50,
  `updatedAt` DATETIME(3) NOT NULL,
  UNIQUE INDEX `inventory_warehouseId_supplyName_key`(`warehouseId`, `supplyName`),
  INDEX `inventory_category_idx`(`category`),
  INDEX `inventory_quantityAvailable_idx`(`quantityAvailable`),
  PRIMARY KEY (`id`),
  CONSTRAINT `inventory_warehouseId_fkey` FOREIGN KEY (`warehouseId`) REFERENCES `warehouses`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `vehicles` (
  `id` VARCHAR(191) NOT NULL,
  `registrationNumber` VARCHAR(60) NOT NULL,
  `vehicleType` VARCHAR(80) NOT NULL,
  `capacity` INTEGER NOT NULL,
  `currentLatitude` DOUBLE NOT NULL,
  `currentLongitude` DOUBLE NOT NULL,
  `status` ENUM('AVAILABLE', 'ASSIGNED', 'IN_TRANSIT', 'DELIVERED', 'MAINTENANCE') NOT NULL DEFAULT 'AVAILABLE',
  `driverName` VARCHAR(120) NOT NULL,
  `isSimulated` BOOLEAN NOT NULL DEFAULT false,
  `lastLocationUpdate` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE INDEX `vehicles_registrationNumber_key`(`registrationNumber`),
  INDEX `vehicles_status_idx`(`status`),
  INDEX `vehicles_currentLatitude_currentLongitude_idx`(`currentLatitude`, `currentLongitude`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `relief_orders` (
  `id` VARCHAR(191) NOT NULL,
  `requestId` VARCHAR(191) NULL,
  `disasterId` VARCHAR(191) NOT NULL,
  `warehouseId` VARCHAR(191) NOT NULL,
  `destinationAreaId` VARCHAR(191) NOT NULL,
  `vehicleId` VARCHAR(191) NULL,
  `priority` ENUM('CRITICAL', 'HIGH', 'MEDIUM', 'LOW') NOT NULL DEFAULT 'HIGH',
  `status` ENUM('REQUESTED', 'ANALYSING', 'AWAITING_APPROVAL', 'APPROVED', 'INVENTORY_RESERVED', 'VEHICLE_ASSIGNED', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED', 'FAILED') NOT NULL DEFAULT 'REQUESTED',
  `aiRecommendation` TEXT NULL,
  `estimatedArrival` DATETIME(3) NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updatedAt` DATETIME(3) NOT NULL,
  INDEX `relief_orders_status_priority_idx`(`status`, `priority`),
  INDEX `relief_orders_disasterId_idx`(`disasterId`),
  INDEX `relief_orders_warehouseId_idx`(`warehouseId`),
  INDEX `relief_orders_vehicleId_idx`(`vehicleId`),
  PRIMARY KEY (`id`),
  CONSTRAINT `relief_orders_requestId_fkey` FOREIGN KEY (`requestId`) REFERENCES `relief_requests`(`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `relief_orders_disasterId_fkey` FOREIGN KEY (`disasterId`) REFERENCES `disaster_events`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `relief_orders_warehouseId_fkey` FOREIGN KEY (`warehouseId`) REFERENCES `warehouses`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `relief_orders_destinationAreaId_fkey` FOREIGN KEY (`destinationAreaId`) REFERENCES `affected_areas`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `relief_orders_vehicleId_fkey` FOREIGN KEY (`vehicleId`) REFERENCES `vehicles`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `order_items` (
  `id` VARCHAR(191) NOT NULL,
  `orderId` VARCHAR(191) NOT NULL,
  `inventoryId` VARCHAR(191) NOT NULL,
  `quantity` INTEGER NOT NULL,
  UNIQUE INDEX `order_items_orderId_inventoryId_key`(`orderId`, `inventoryId`),
  INDEX `order_items_inventoryId_idx`(`inventoryId`),
  PRIMARY KEY (`id`),
  CONSTRAINT `order_items_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `relief_orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `order_items_inventoryId_fkey` FOREIGN KEY (`inventoryId`) REFERENCES `inventory`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `routes` (
  `id` VARCHAR(191) NOT NULL,
  `orderId` VARCHAR(191) NOT NULL,
  `distance` DOUBLE NOT NULL,
  `estimatedDuration` DOUBLE NOT NULL,
  `riskScore` DOUBLE NOT NULL,
  `routeGeometry` LONGTEXT NOT NULL,
  `weatherSummary` TEXT NOT NULL,
  `routingProvider` VARCHAR(60) NOT NULL DEFAULT 'OSRM',
  `isEstimated` BOOLEAN NOT NULL DEFAULT false,
  `warnings` TEXT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `routes_orderId_idx`(`orderId`),
  PRIMARY KEY (`id`),
  CONSTRAINT `routes_orderId_fkey` FOREIGN KEY (`orderId`) REFERENCES `relief_orders`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `weather_records` (
  `id` VARCHAR(191) NOT NULL,
  `locationName` VARCHAR(140) NOT NULL,
  `latitude` DOUBLE NOT NULL,
  `longitude` DOUBLE NOT NULL,
  `temperature` DOUBLE NOT NULL,
  `rainfall` DOUBLE NOT NULL,
  `windSpeed` DOUBLE NOT NULL,
  `humidity` DOUBLE NOT NULL,
  `weatherCondition` VARCHAR(120) NOT NULL,
  `riskLevel` ENUM('LOW', 'MODERATE', 'HIGH', 'CRITICAL') NOT NULL DEFAULT 'LOW',
  `source` VARCHAR(80) NOT NULL DEFAULT 'Open-Meteo API',
  `isForecast` BOOLEAN NOT NULL DEFAULT false,
  `observedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `weather_records_latitude_longitude_observedAt_idx`(`latitude`, `longitude`, `observedAt`),
  INDEX `weather_records_riskLevel_idx`(`riskLevel`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `agent_executions` (
  `id` VARCHAR(191) NOT NULL,
  `agentName` VARCHAR(100) NOT NULL,
  `action` VARCHAR(160) NOT NULL,
  `inputSummary` LONGTEXT NOT NULL,
  `outputSummary` LONGTEXT NOT NULL,
  `status` ENUM('RUNNING', 'COMPLETED', 'FAILED') NOT NULL DEFAULT 'COMPLETED',
  `executionTime` INTEGER NOT NULL,
  `errorMessage` TEXT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `agent_executions_agentName_status_idx`(`agentName`, `status`),
  INDEX `agent_executions_createdAt_idx`(`createdAt`),
  PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `notifications` (
  `id` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NULL,
  `title` VARCHAR(180) NOT NULL,
  `message` TEXT NOT NULL,
  `severity` ENUM('LOW', 'MODERATE', 'HIGH', 'CRITICAL') NOT NULL DEFAULT 'MODERATE',
  `isRead` BOOLEAN NOT NULL DEFAULT false,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `notifications_userId_isRead_idx`(`userId`, `isRead`),
  INDEX `notifications_createdAt_idx`(`createdAt`),
  PRIMARY KEY (`id`),
  CONSTRAINT `notifications_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `audit_logs` (
  `id` VARCHAR(191) NOT NULL,
  `userId` VARCHAR(191) NULL,
  `action` VARCHAR(120) NOT NULL,
  `entityType` VARCHAR(80) NOT NULL,
  `entityId` VARCHAR(100) NOT NULL,
  `details` TEXT NULL,
  `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX `audit_logs_entityType_entityId_idx`(`entityType`, `entityId`),
  INDEX `audit_logs_userId_idx`(`userId`),
  INDEX `audit_logs_createdAt_idx`(`createdAt`),
  PRIMARY KEY (`id`),
  CONSTRAINT `audit_logs_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
