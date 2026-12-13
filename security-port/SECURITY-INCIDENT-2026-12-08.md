# Security incident 8–9 Dec 2026: kya hua, kya fix kiya, kya baaki hai

> Yeh file sirf team ke andar ke liye hai. Ise git mein commit nahi karna (`.gitignore` mein hai).
> Isme koi password ya secret nahi likha hai, aur aage bhi mat likhna.

## 1. Short summary

- **Kya hua:** 8 Dec 2026 dopahar (~15:30 IST) se 9 Dec 2026 dopahar tak ek bahar ke attacker ne admin backend ki GraphQL API ko **bina login** ke use kiya. Usne admin accounts banaye, khud ko Super Admin banaya, roles badle, settings chhedi aur nakli balance daala.
- **Kaise hua:** admin API par koi global login check nahi tha. 611 resolvers mein se 218 bina authorization ke chal rahe the, aur roles JWT ke andar se padhe jaate the (DB se nahi).
- **Kya kiya:** code fix (commit `02621459`), database cleanup SQL, whitelabel delete script (commit `e57b454f`), player backend hardening, aur git se secrets ki tracking hatayi.
- **Kya baaki hai:** server par cleanup aur deploy, apnacasino ko delete karna, hacker accounts delete karna, secrets rotate karna (section 8 aur 9).

## 2. Kaise pata chala

Admin panel ke Audit Events mein aise kaam dikhe jo team ne nahi kiye the:

- Actor "System", reason `arx6472-poc`
- Login karne wale "Arx6410C/D" jaise naam, `@euploading.com` emails

Production database ka dump (`prod_db_data`) local Postgres mein restore karke saare audit logs, users, roles aur settings check kiye gaye.

## 3. Attacker ne kya kiya (9 Dec ke dump ke hisaab se)

| Kya | Detail |
|---|---|
| Accounts banaye | 27 accounts, ids 826–853 (829 chhod kar, woh asli player hai). Naam `arx…`, emails `@euploading.com`, phone `9000…` |
| Roles | 35 naye roles banaye (ids 52–86). cric01 ke "Whitelabel Admin" (role 6) aur default ke "Whitelabel Admin" (role 2) ki saari permissions hata kar ek `all:*` daal di |
| apnacasino admin | user 751 ko do extra "Super Admin" roles (1 aur 66) de diye |
| apnacasino branding | logo aur favicon mein SVG payload daala |
| Webhooks | `webhook.site` par data bhejne wale webhooks set kiye |
| Payment gateway | apnacasino ki pg setting (id 3) ki key overwrite ki (user 846 ne). **Asli key DB mein nahi bachi** |
| OTP providers | do test OTP providers (ids 3, 4) daale |
| Automation rule | ek rule `f8d42ebc-5d75-42c7-8b8c-7fea61b3841c` banaya |
| Settlements | do nakli settlements (ids 1, 2) |
| Withdrawal | withdrawal 1097 (₹100) pending daali |
| Nakli balance | 7 accounts mein `admin_adjustment` se paisa daala (table niche) |
| Sessions | players ke sessions terminate kiye (reason `arx6472-poc`) |

**9 Dec, dump ke baad:** account 838 (`ananya1997xyz`, apnacasino) mein 14:42–14:43 IST par 4 `admin_adjustment` entries se ₹9,97,491 daale gaye. Kul balance ₹9,98,491 ho gaya. Yeh sirf DB mein likha nakli paisa hai, gateway se koi deposit nahi aaya. Yaani attacker 9 Dec dopahar tak bhi active tha, kyunki fix tab tak deploy nahi hua tha.

**Nakli balance wale accounts:**

| id | tenant | cash | bonus |
|---|---|---|---|
| 826 | apnacasino-com | 12 | 50 |
| 827 | cric01-com | 0 | 500 |
| 828 | default | 5,000 | 0 |
| 831 | default | 100 | 0 |
| 838 | apnacasino-com | 9,98,491 | 0 |
| 844 | apnacasino-com | 100 | 0 |
| 846 | apnacasino-com | 201 | 0 |

**Jo nahi mila:**
- Matka "imports" sirf dry run the (`matkas` table khaali).
- 18 agents mein se koi naya nahi bana. Attacker ka ek agent login fail hua.
- 8 Dec shaam ke 3 password resets (user 2, user 1 via `server-script`, user 751) team ne khud kiye the, confirm ho gaya.

**Jo pakka nahi keh sakte:**
- `agents.setAgentCredentials` bina login ke chal sakta tha aur audit mein record nahi hota tha. Isliye agents ke password badle gaye ya nahi, pata nahi chal sakta.
- WeLivePay ke `webhook_token` (dono tenants ke) shayad padh liye gaye.

## 4. Root cause (asli kamzori)

1. **Koi global login gate nahi tha.** Har resolver khud check karta tha. 611 mein se 218 resolvers bina kisi check ke chal jaate the, jaise `adjustWallet`, `assignRole`, `createWhitelabel`, `setAgentCredentials`.
2. **Roles JWT se padhe jaate the.** Token mein `roles: ['Super Admin']` likha ho to backend use maan leta tha.
3. **Player aur admin ek hi `users` table aur ek hi `JWT_SECRET` use karte hain.** Isliye player ka token admin API par bhi valid tha.
4. **Account ki halat check nahi hoti thi.** Role-less, suspended ya delete ho chuka account bhi token se chal jaata tha.
5. **WebSocket subscriptions** bina token ke connect ho jaate the (wallet, deposit, audit data stream).
6. **Target ka check nahi tha.** Kisi bhi tenant ka staff ya agent kisi bhi user (Super Admin bhi) ko suspend ya force-logout kar sakta tha.
7. **Audit mein actor "System"** aata tha, kyunki resolvers `ctx.user.id` padhte the jabki token mein `sub` hota hai.

## 5. Code fixes: admin backend (commit `02621459`)

### 5.1 Global login gate
- **Files:** `admin-backend/src/graphql/register.ts` (naya; mercurius setup `index.ts` se yahan aaya), `admin-backend/src/domains/common/operationGate.ts` (naya)
- Har GraphQL operation se pehle `preExecution` hook chalta hai.
- Bina login ke sirf yeh chalte hain: `health`, `whitelabelCurrent`, `login`, `logout`, `agents.agentLogin` (aur GraphiQL on ho to introspection).
- Error messages admin UI ke hisaab se rakhe:
  - token nahi bheja → `Authentication required`
  - token bheja par reject hua → `Unauthorized: authentication required` (UI isse logout karta hai)
  - permission nahi hai → `Forbidden: insufficient permissions for <mutation>`
- Session invalid ho (password reset, force logout) to `Session invalid: please log in again`. Login isse exempt hai.

### 5.2 Mutations par permission rules
- **File:** `admin-backend/src/domains/common/operationPermissions.ts` (naya)
- 85 mutations (60 root + 25 `agents.*`) jinme apna permission check nahi tha, unke rules ek jagah:
  - **Sirf platform Super Admin:** `assignRole`, `removeRole`, `upsertRole`, `adjustWhitelabelCredit`, `createWhitelabel`, `resetWhitelabelAdminPassword`, `generateSettlement`, `markSettlementSettled`, `exportSettlementsCSV`, `agents.setAgentCredentials`
  - **Permission chahiye:** jaise `adjustWallet` / `setWithdrawalLock` → `players.wallet:update`; `setUserStatus` → `players.profile:update` ya `security.support-admins:update`; agent credit mutations → `agents.credit:update`
  - **Sirf admin (agent nahi):** `createPlayer`, whitelabel-player credit mutations
  - **Koi bhi logged-in session:** apna password badalna, preferences, notifications read
- `hasPermission` ab `admin-backend/src/domains/common/permissionCheck.ts` mein hai (DB-free); `auth.ts` use re-export karta hai.

### 5.3 Session sakht
- **Files:** `admin-backend/src/domains/common/auth.ts`, `admin-backend/src/domains/common/adminSession.ts` (naya)
- Token mein `type: 'admin'` ya `type: 'agent'` hona zaroori. Player token aur bina type wale purane admin tokens reject hote hain.
- Account DB mein hona chahiye, `active` hona chahiye aur kam se kam ek role hona chahiye.
- Roles **har request par DB se** aate hain, user ke apne tenant mein. Token ke roles ignore hote hain.
- "Super Admin" sirf `default` tenant mein maana jaata hai. Kisi whitelabel mein "Super Admin" naam ka role bana ho to woh platform admin nahi hai. Context mein `isPlatformAdmin = true` sirf asli platform Super Admin ko milta hai.
- Token version mismatch hone par session invalid.

### 5.4 Login
- **Files:** `admin-backend/src/domains/users/resolvers/mutations.ts`, `admin-backend/src/repos/users/usersRepo.ts`
- Login ab `status` check karta hai. Suspended ya role-less account ko "Invalid credentials" milta hai.
- Naye token mein `type: 'admin'` hota hai.
- **Asar:** deploy ke baad saare admins ko ek baar dobara login karna padega.

### 5.5 WebSocket subscriptions
- **File:** `admin-backend/src/graphql/register.ts`
- `subscription.onConnect` mein `connection_init` payload ke headers se wahi auth context banta hai jo HTTP mein banta hai. Session nahi hai to connection band.

### 5.6 Target account check
- **Files:** `admin-backend/src/domains/common/userTarget.ts` (naya), users aur players resolvers
- 16 mutations jo kisi user id par kaam karti hain, ab pehle check karti hain ki caller us account par kaam kar sakta hai:
  - users domain: `setUserDomainBets`, `setUserBonusAllowed`, `setUserVipTier`, `setUserStatus`, `setRequirePasswordReset`, `setWithdrawalLock`, `updatePlayerRemark`, `forceLogoutUser`, `upsertPlayerLimits`, `adjustWallet`
  - players domain: `changePlayerPassword`, `terminatePlayerSessions`, `lockPlayerAccount`, `suspendPlayer`, `blockPlayer`, `unblockPlayer`
- Rules:
  - doosre tenant ka account → `User not found`
  - platform Super Admin ko sirf platform Super Admin chhed sakta hai
  - role wale (staff) account ko sirf `security.support-admins:update` wala chhed sakta hai
  - agent sirf apne (aur sub-agents ke) players par kaam kar sakta hai

### 5.7 Whitelabel ke credit figures
- **File:** `admin-backend/src/domains/common/resolvers/index.ts`
- `Whitelabel` ke `creditLimit`, `creditUsed`, `creditAvailable`, `creditAlertThreshold`, `sharingRates`, `settlementBalance*` fields bina login ke `null` aate hain (login page ki branding chalti rahti hai).

## 6. Code fixes: player backend (commit `02621459`)

- **Files:** `user-backend/src/domains/common/authRules.ts`, `user-backend/src/domains/common/attemptLimiter.ts` (naye), `user-backend/src/domains/user/services/authService.ts`, `user-backend/src/index.ts`
- OTP ab `crypto.randomInt` se banta hai (`Math.random` nahi). 4 digit hi rakha, kyunki apps mein 4 digit ka input hai.
- Limits (har 15 minute mein):
  - OTP request: 5 per phone + tenant + purpose, aur 10 per phone kul (tenant header badal kar bypass na ho)
  - galat OTP: 5 per phone + tenant + purpose (naya OTP mangne se reset nahi hota)
  - password login: 8 per identifier + tenant (sahi login par reset)
- `resetPassword`: inactive account ko mana karta hai, aur reset ke baad token version badha deta hai (purane sessions khatam).
- GraphiQL production mein band (`NODE_ENV=production` hona chahiye).

## 7. Database scripts

### 7.1 Cleanup SQL
- **File:** `admin-backend/scripts/sql/incident-2026-12-08-cleanup.sql`
- Ek transaction mein chalti hai. File ki aakhri line `ROLLBACK;` hai, yaani default dry run. Apply karne ke liye aakhri line `COMMIT;` karni hai.
- Har step se pehle check karti hai ki data dump jaisa hi hai, warna ruk jaati hai. Do baar chalana safe hai.
- Kya karti hai:
  1. 27 accounts lock: `suspended`, token version badha, password hash `!locked-incident-2026-12-08`
  2. un accounts ke saare roles hatana, aur user 751 ke extra roles 1 aur 66 hatana
  3. roles 52–86 aur unki permissions delete
  4. role 6 (cric01, 46 permissions) aur role 2 (default, 45) June backup se restore; attacker ki permission rows delete
  5. apnacasino logo/favicon null, `webhook.site` webhooks null, pg setting id 3 disable, OTP providers 3/4, automation rule aur settlements 1/2 delete
  6. lock hue accounts ki pending withdrawals cancel aur payout accounts soft-delete
- Wallets aur ledgers ko haath nahi lagati (uske liye section 7.3).
- Aakhir mein reports A–F print karti hai: kis ke paas admin role hai, `all:*` roles, naye roles, Whitelabel Admin roles, nakli balance, settings.
- Production ke dry run (9 Dec) mein reports bilkul expected aayin. Admin sirf users 1, 2, 751, 757, 758, 759, 794 bache.

### 7.2 Whitelabel permanent delete (commit `e57b454f`)
- **Files:** `admin-backend/scripts/purgeWhitelabel.ts`, `admin-backend/src/domains/common/whitelabelPurgePlan.ts`
- **Command:** `npm run purge:whitelabel -- --tenant <id>` (dry run), `... --apply` (id dobara type karna padta hai)
- Kya delete hota hai: har table jisme `tenant` / `tenant_id` / `whitelabel_id` column hai, aur woh tables jo bina tenant column ke inse jude hain (bonus, VIP, matka instances, agent data). Foreign keys ke order mein delete, sabse aakhir mein whitelabel ki row.
- Safety:
  - `default` tenant kabhi delete nahi hota
  - ek transaction mein chalta hai
  - agar whitelabel ki koi row bach jaaye, ya kisi doosre tenant ki row count badle, to ROLLBACK
- Prod copy par apnacasino ka test: 45 tables, ~38.4 lakh rows (zyadatar `reporting_daily_snapshots`), checks pass. Platform ki 4 audit entries jinme apnacasino ka naam hai, jaan-boojh kar rakhi hain.
- **Zaroori:** delete ke baad domain (nginx/DNS) bhi hatana, warna woh domain default site dikhayega.

### 7.3 User delete (pehle se tha)
- `npm run purge:user-refund -- --userId <id> --tenant <tenant>` (dry run), `--apply` se commit
- User ka saara data delete karta hai aur nakli balance ki wajah se kata whitelabel credit wapas karta hai.

## 8. Server par karne wale kaam (order mein)

Server path: `/home/gd-new`. DB DigitalOcean managed Postgres 17 hai, isliye client `/usr/lib/postgresql/17/bin/` wala use karna.

- [x] Code commit + push (`02621459`, `e57b454f`)
- [x] Backup: `~/gd-before-cleanup-2026-12-09-0926.sql.gz` (134 MB). **Ise delete mat karna**, yeh incident ka saboot bhi hai.
- [x] Cleanup SQL ka dry run
- [ ] Cleanup SQL COMMIT + `pm2 restart admin-backend user-backend`
- [ ] Admin login, players, withdrawals aur agent login ek baar check
- [ ] `git pull`, `npm install` (admin-backend), phir `npm run purge:whitelabel -- --tenant apnacasino-com` (dry run), phir `--apply`, phir restart
- [ ] apnacasino.com ka nginx config / DNS hatana
- [ ] Hacker accounts `purge:user-refund` se delete: cric01-com 827, 847, 850, 851; default 828, 831
- [ ] `select id, tenant, username, phone, created_at from users where id > 853` se dump ke baad bane naye accounts check
- [ ] Account 838 ki withdrawals check (koi approved/paid ho to gateway par rokna). apnacasino delete hone par yeh account bhi delete ho jayega.

## 9. Secrets rotate karna (zaroori)

Yeh secrets git history mein hain (`production_env/` aur `backups/` pehle commit hue the). Tracking hata di hai, par history mein ab bhi hain. Isliye **inhe badalna zaroori hai**:

| Secret | Kaise |
|---|---|
| DB password (`doadmin`) | DigitalOcean → Databases → Users & Databases → Reset. Naya URL dono backends ki `.env` mein |
| `JWT_SECRET` | har backend ka alag: `openssl rand -base64 48` |
| `PAYMENT_CREDENTIALS_KEY` | `openssl rand -base64 32`, dono backends mein **same** |
| `INTERNAL_API_KEY`, `BET_TOOL_API_KEY` | naya value, saari jagah same |
| `GMAG_SECRET_KEY`, casino private key | provider se nayi |
| S3 keys | AWS mein nayi key, purani delete |
| WeLivePay webhook tokens | WeLivePay dashboard se |
| Agent passwords | 18 agents ke password reset karke naye bhejo |

**Dhyan rahe:** agar `PAYMENT_CREDENTIALS_KEY` set nahi hai, to payment gateway aur OTP provider ki keys `JWT_SECRET` se encrypt hoti hain (`shared/src/security/cryptoVault.ts`). Isliye `JWT_SECRET` ke saath `PAYMENT_CREDENTIALS_KEY` set karo, restart karo, aur phir admin panel mein saari gateway aur OTP keys dobara daalo. Restart par saare players aur admins logout honge.

Saath mein check karo ki Postgres sirf trusted sources (apne droplet) se khula ho.

## 10. Testing

Sab tests prod data ki local copy (aur uske throwaway clones) par chale. Production ko kabhi touch nahi kiya.

| Kya | Result |
|---|---|
| admin-backend `npm run build` | 0 errors |
| admin-backend unit tests (`src/domains/common/__tests__`) | 102 pass |
| admin-backend integration (`src/graphql/__tests__/authGate.integration.test.ts`, prod copy) | 18 pass |
| admin-backend poora suite (apnacasino purge ke baad wale clone par) | 358 pass |
| user-backend `npm run build` | 0 errors |
| user-backend poora suite | 180 pass |
| cleanup SQL | clone par do baar commit, expected result |
| purge:whitelabel | clone par dry run, galat confirm, apply, dobara run |

**Fix se pehle copy par yeh sab chal raha tha** (ab band hai):
- bina token `adjustWallet` resolver tak pahunchna
- bina token whitelabels ki list padhna
- player token se admin API use karna
- role-less account ka JWT mein "Super Admin" likh kar admin banna
- non-existent user ke token se login rehna
- bina token WebSocket connect hona

**Jo test nahi hua:**
- browser se UI flow
- user-backend mein limiter ka `authService.ts` mein jodna
- target check ka integration test sirf `setUserStatus` par hai, baaki 15 jagah code padh kar dekha

Tests kaise chalayein (DB wale tests sirf local copy par):
```bash
cd admin-backend
node --import tsx --test src/domains/common/__tests__/*.test.ts
AUTH_GATE_TEST_DATABASE_URL=postgresql://postgres@localhost/<local-copy> \
  node --import tsx --test --test-force-exit src/graphql/__tests__/authGate.integration.test.ts
```

## 11. Git hygiene

- `production_env/` aur `backups/gd_before_jagat_delete.sql` git tracking se hataye. Files disk par hain.
- `.gitignore` mein: `production_env/`, `backups/`, `prod_db_data`, `*.dump`, aur yeh file.
- History rewrite **nahi** kiya. Isliye secrets rotate karna zaroori hai (section 9).

## 12. Abhi bhi khule kaam (agla round)

- **Audit actor:** kai resolvers abhi bhi `ctx.user.id` padhte hain (87 jagah), isliye audit mein actor "System" aata hai. Ise `ctx.user.sub` (aur agent id) par laana hai.
- **Read permissions:** logged-in kam-permission staff kai queries aur subscriptions padh sakta hai. Queries ka central permission check nahi hai.
- **Role escalation:** `createRBACRole` / `setRBACRolePermissions` mein check nahi hai. Tenant admin apne tenant ke role ko `all:*` de sakta hai.
- **WebSocket:** force logout ke baad pehle se khula subscription band nahi hota.
- **OTP limits memory mein hain:** restart par reset, aur ek se zyada process ho to alag-alag. IP limit nahi hai. Nginx/Cloudflare par `/graphql` rate limit lagao.
- **Player `changePassword`** doosre devices ke sessions khatam nahi karta.
- **`sql.raw` queries** reporting mein review karni hain (`casinoReportingRepo.ts`, `AgentFilterUtils.ts`, `snapshotAuditRepo.ts`, `shared/reportingSql.ts`).
- Agent target scoping baaki agent mutations par bhi.
- Admin aur player backends ka `JWT_SECRET` alag karna (section 9).

## 13. Local machine cleanup

- Prod data ki copy wala temporary Postgres band karna:
  `/opt/homebrew/opt/postgresql@17/bin/pg_ctl -D /private/tmp/claude-501/s/374066897918/scratchpad/pgdata stop && rm -rf /private/tmp/claude-501/s/374066897918/scratchpad/pgdata`
- Repo folder ki `prod_db_data` file (saare players ka data) repo se bahar kisi safe jagah rakho ya delete karo.
