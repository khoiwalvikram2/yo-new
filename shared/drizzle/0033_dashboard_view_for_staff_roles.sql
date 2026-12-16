-- Staff template roles reach the dashboard: overview.dashboard:view for the seven named roles in every tenant (custom roles untouched).
INSERT INTO permissions(tenant,domain,action)
SELECT t.tenant,'overview.dashboard','view' FROM (SELECT DISTINCT tenant FROM roles) t
ON CONFLICT(tenant,domain,action) DO NOTHING;
--> statement-breakpoint
INSERT INTO role_permissions(tenant,role_id,permission_id)
SELECT r.tenant,r.id,p.id FROM roles r JOIN permissions p ON p.tenant=r.tenant AND p.domain='overview.dashboard' AND p.action='view'
WHERE r.name IN ('Finance Manager','Customer Support','Compliance Officer','Marketing Manager','Sports Operator','Casino Operator','Matka Operator')
ON CONFLICT(role_id,permission_id,tenant) DO NOTHING;
