DROP TABLE IF EXISTS admin_tours;
DROP TABLE IF EXISTS player_sanctions;
UPDATE admin_accounts SET role = 'READ_ONLY' WHERE role IN ('GAME_MASTER','SUPPORT','MODERATOR');
ALTER TABLE admin_accounts DROP CONSTRAINT IF EXISTS admin_accounts_role_check;
ALTER TABLE admin_accounts ADD CONSTRAINT admin_accounts_role_check CHECK (role IN (
    'SUPER_ADMIN','OPERATIONS_ADMIN','FINANCE_ADMIN','RISK_ADMIN','CONTENT_ADMIN','READ_ONLY'));
