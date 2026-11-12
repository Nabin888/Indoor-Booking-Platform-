-- Two-step sign-in is optional (ADMIN_MFA_REQUIRED). An active staff account still needs a password.
ALTER TABLE "AdminUser" DROP CONSTRAINT "AdminUser_active_has_mfa";
ALTER TABLE "AdminUser" ADD CONSTRAINT "AdminUser_active_has_password" CHECK (
  "status" <> 'ACTIVE' OR "passwordHash" IS NOT NULL
);
