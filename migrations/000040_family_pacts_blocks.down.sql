DROP TABLE IF EXISTS family_block_claims;
DROP TABLE IF EXISTS district_blocks;
DROP TABLE IF EXISTS family_pacts;
UPDATE family_members SET role = 'MEMBER' WHERE role IN ('RECRUITER', 'DIPLOMAT');
ALTER TABLE family_members DROP CONSTRAINT IF EXISTS family_members_role_check;
ALTER TABLE family_members ADD CONSTRAINT family_members_role_check CHECK (role IN ('BOSS', 'UNDERBOSS', 'MEMBER'));
