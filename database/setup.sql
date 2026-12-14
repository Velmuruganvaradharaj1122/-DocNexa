-- Run as a MySQL administrator in Workbench. Replace password before execution.
CREATE DATABASE IF NOT EXISTS DocNexa_dms CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'DocNexa_dms'@'localhost' IDENTIFIED BY 'REPLACE_WITH_STRONG_PASSWORD';
GRANT ALL PRIVILEGES ON DocNexa_dms.* TO 'DocNexa_dms'@'localhost';
-- Django migrations create the schema; do not import a competing schema.
    