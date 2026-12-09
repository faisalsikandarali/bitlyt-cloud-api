-- BitLyt Print Cloud SaaS — Production MySQL Schema (Hostinger Compatible)
-- Import this file via Hostinger phpMyAdmin or MySQL CLI

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- 1. Pricing Plans (3 Tiers controlled by Super Admin)
CREATE TABLE IF NOT EXISTS plans (
    id INT AUTO_INCREMENT PRIMARY KEY,
    code ENUM('local', 'online', 'multi') NOT NULL UNIQUE,
    name VARCHAR(100) NOT NULL,
    description VARCHAR(255) DEFAULT '',
    price_monthly DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    max_pcs INT NOT NULL DEFAULT 1,
    max_employees INT NOT NULL DEFAULT 1,
    allow_cloud_sync TINYINT(1) NOT NULL DEFAULT 0,
    allow_owner_dashboard TINYINT(1) NOT NULL DEFAULT 0,
    allow_anti_theft TINYINT(1) NOT NULL DEFAULT 0,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Seed 3 Default Pricing Plans
INSERT INTO plans (code, name, description, price_monthly, max_pcs, max_employees, allow_cloud_sync, allow_owner_dashboard, allow_anti_theft)
VALUES
    ('local',  'Starter (Local DB)',      'Single PC offline SQLite mode with QR portal & CNIC print', 1000.00, 1, 1, 0, 0, 0),
    ('online', 'Pro (Online DB)',         'Cloud MySQL sync, Ghar se Live Sales Dashboard & Anti-Theft Alerts', 2500.00, 2, 3, 1, 1, 1),
    ('multi',  'Enterprise (Multi-System)', 'Multiple PCs & Branches under 1 Owner with full Anti-Theft Audit', 5000.00, 10, 25, 1, 1, 1)
ON DUPLICATE KEY UPDATE
    name = VALUES(name),
    description = VALUES(description);

-- 2. Users (Super Admin, Shop Owners, Shop Employees)
CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    email VARCHAR(160) NOT NULL UNIQUE,
    phone VARCHAR(30) DEFAULT '',
    password_hash VARCHAR(255) NOT NULL,
    role ENUM('super_admin', 'owner', 'employee') NOT NULL DEFAULT 'owner',
    owner_id INT NULL,
    shop_id INT NULL,
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    last_login_at TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_users_role (role),
    INDEX idx_users_owner (owner_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Shops / Branches
CREATE TABLE IF NOT EXISTS shops (
    id INT AUTO_INCREMENT PRIMARY KEY,
    owner_id INT NOT NULL,
    shop_name VARCHAR(150) NOT NULL,
    phone VARCHAR(30) DEFAULT '',
    city VARCHAR(80) DEFAULT '',
    address VARCHAR(255) DEFAULT '',
    is_active TINYINT(1) NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_shops_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Licenses / Keys (Issued by Super Admin after Payment)
CREATE TABLE IF NOT EXISTS licenses (
    id INT AUTO_INCREMENT PRIMARY KEY,
    license_key VARCHAR(40) NOT NULL UNIQUE,
    owner_id INT NOT NULL,
    plan_id INT NOT NULL,
    status ENUM('pending', 'active', 'suspended', 'expired') NOT NULL DEFAULT 'pending',
    max_pcs INT NOT NULL DEFAULT 1,
    issued_by INT NULL,
    activated_at TIMESTAMP NULL,
    expires_at TIMESTAMP NULL,
    reminder_count INT NOT NULL DEFAULT 0,
    last_reminded_at TIMESTAMP NULL,
    last_reminder_msg VARCHAR(255) DEFAULT '',
    notes VARCHAR(255) DEFAULT '',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_licenses_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_licenses_plan FOREIGN KEY (plan_id) REFERENCES plans(id),
    INDEX idx_licenses_key (license_key),
    INDEX idx_licenses_status (status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Registered Shop PCs (Machine Fingerprint Binding)
CREATE TABLE IF NOT EXISTS devices (
    id INT AUTO_INCREMENT PRIMARY KEY,
    license_id INT NOT NULL,
    shop_id INT NULL,
    machine_code VARCHAR(128) NOT NULL,
    pc_name VARCHAR(120) DEFAULT '',
    os_info VARCHAR(120) DEFAULT '',
    is_blocked TINYINT(1) NOT NULL DEFAULT 0,
    last_seen_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_license_machine (license_id, machine_code),
    CONSTRAINT fk_devices_license FOREIGN KEY (license_id) REFERENCES licenses(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Payments (Manual JazzCash/EasyPaisa/Bank verification -> Super Admin issues Key)
CREATE TABLE IF NOT EXISTS payments (
    id INT AUTO_INCREMENT PRIMARY KEY,
    owner_id INT NOT NULL,
    plan_id INT NOT NULL,
    amount DECIMAL(10, 2) NOT NULL,
    method VARCHAR(50) NOT NULL DEFAULT 'easypaisa',
    trx_ref VARCHAR(120) NOT NULL,
    status ENUM('pending', 'verified', 'rejected') NOT NULL DEFAULT 'pending',
    license_id INT NULL,
    verified_by INT NULL,
    verified_at TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_payments_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_payments_plan FOREIGN KEY (plan_id) REFERENCES plans(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. Synced Print Jobs (For Owner Ghar-Baithe Live Sales & Reports)
CREATE TABLE IF NOT EXISTS print_jobs_sync (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    owner_id INT NOT NULL,
    shop_id INT NULL,
    device_id INT NULL,
    employee_id INT NULL,
    local_job_id INT NOT NULL,
    local_job_token VARCHAR(30) NOT NULL,
    total_files INT NOT NULL DEFAULT 1,
    total_pages INT NOT NULL DEFAULT 1,
    total_amount DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    payment_method VARCHAR(30) DEFAULT 'cash',
    job_status VARCHAR(30) DEFAULT 'printed',
    printed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_device_local_job (device_id, local_job_id),
    INDEX idx_sync_owner_date (owner_id, printed_at),
    CONSTRAINT fk_sync_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 8. Anti-Theft Print Audit Logs (Windows PrintService Event 307 / Bypass Detection)
CREATE TABLE IF NOT EXISTS print_audit_logs (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    owner_id INT NOT NULL,
    shop_id INT NULL,
    device_id INT NULL,
    employee_id INT NULL,
    os_job_id VARCHAR(64) DEFAULT '',
    os_doc_name VARCHAR(255) DEFAULT '',
    os_user VARCHAR(120) DEFAULT '',
    printer_name VARCHAR(160) DEFAULT '',
    pages_printed INT NOT NULL DEFAULT 1,
    is_billed TINYINT(1) NOT NULL DEFAULT 0,
    alert_type ENUM('matched', 'unbilled_bypass', 'counter_mismatch') NOT NULL DEFAULT 'unbilled_bypass',
    detected_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_audit_owner_alert (owner_id, alert_type, detected_at),
    CONSTRAINT fk_audit_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 9. Customer Support Tickets (Owner Requests -> Super Admin Reply)
CREATE TABLE IF NOT EXISTS support_tickets (
    id INT AUTO_INCREMENT PRIMARY KEY,
    owner_id INT NOT NULL,
    subject VARCHAR(160) NOT NULL,
    message TEXT NOT NULL,
    status ENUM('open', 'replied', 'closed') NOT NULL DEFAULT 'open',
    admin_reply TEXT NULL,
    replied_by INT NULL,
    replied_at TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_support_owner FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;
