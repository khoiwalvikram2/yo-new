# Security fixes: technical guide (doosre codebase mein port karne ke liye)

Yeh guide un sab code changes ki technical detail hai jo 8–9 Dec 2026 ke incident ke baad kiye gaye. Maksad: same project ki doosri copy mein (khud ya AI ke through) yahi changes lagana.

Is folder mein do cheezein hain:
- `security-fixes.patch`: dono commits (`02621459`, `e57b454f`) ka poora code diff, git ke `47d39da8` ke upar se. Isme sirf code hai: na secrets, na incident ki SQL (woh is database ke ids par bani hai).
- Yeh file: har change kya hai, kyun hai, aur kaise lagana hai.

Incident ki kahani aur server ke kaam `docs/SECURITY-INCIDENT-2026-12-08.md` mein hain.

---

## 0. Sabse jaldi tareeka: patch lagao

Agar doosra codebase lagbhag same hai:

```bash
cd <doosra-repo>
git checkout -b security-fixes
git apply --3way --check /path/to/security-fixes.patch   # pehle check
git apply --3way /path/to/security-fixes.patch
git status
```

- `--check` bina error ke chale to patch seedha lag jayega.
- Kuch files mein conflict aaye to `git apply --3way` un files mein conflict markers daal dega. Unhe haath se ya AI se theek karo, section 2–6 padh kar.
- Phir section 8 ke tests aur build chalao.

Agar code kaafi alag hai to patch mat lagao. Section 9 wala prompt AI ko do, saath mein yeh file aur patch file.

---

## 1. Overview: kya badla, ek nazar mein

| # | Kya | Kahan | Naya / badla |
|---|---|---|---|
| 1 | Global auth gate (har GraphQL operation par) | `admin-backend/src/graphql/register.ts`, `domains/common/operationGate.ts` | naya |
| 2 | 85 mutations ke permission rules | `domains/common/operationPermissions.ts` | naya |
| 3 | `hasPermission` DB-free file mein | `domains/common/permissionCheck.ts` | naya (auth.ts se move) |
| 4 | Admin session rules (token type, account active, roles DB se) | `domains/common/adminSession.ts`, `domains/common/auth.ts` | naya + badla |
| 5 | Login mein status check + `type: 'admin'` | `domains/users/resolvers/mutations.ts`, `repos/users/usersRepo.ts` | badla |
| 6 | WebSocket subscription auth | `graphql/register.ts` | naya |
| 7 | Target account check (16 mutations) | `domains/common/userTarget.ts` + users/players resolvers | naya + badla |
| 8 | Whitelabel credit fields bina login ke null | `domains/common/resolvers/index.ts` | badla |
| 9 | `index.ts` se mercurius setup hata kar `registerGraphql` | `admin-backend/src/index.ts` | badla |
| 10 | Whitelabel purge script | `admin-backend/scripts/purgeWhitelabel.ts`, `domains/common/whitelabelPurgePlan.ts`, `package.json` | naya |
| 11 | Player backend: OTP crypto, rate limits, reset hardening, GraphiQL | `user-backend/src/domains/common/*`, `authService.ts`, `index.ts` | naya + badla |

Saare paths `admin-backend/src/...` ke andar hain jab tak alag na likha ho.

**Design ka core idea:**
- Pehle har resolver ko khud auth check karna hota tha, aur bahut se nahi karte the.
- Ab ulta hai: **default band**. Ek central hook har operation ko rokta hai, sirf login page ke kuch fields khule hain.
- Jin mutations mein apna permission check nahi tha, unke liye ek table hai.
- Role aur account ki halat hamesha DB se aati hai, token par bharosa nahi.

---

## 2. Admin backend: auth gate

### 2.1 `domains/common/operationGate.ts` (naya, DB-free)

Kaam: GraphQL document dekh kar batana ki operation chalna chahiye ya nahi.

- `collectRootFields(document)`: document ke saare root fields nikalta hai.
  - Fragments aur inline fragments follow karta hai. Alias ignore karta hai, schema ka asli field naam leta hai.
  - `mutation { agents { ... } }` jaise namespace ke andar ke fields bhi nikalta hai (`namespace: 'agents'`).
  - Document mein jitne bhi operations hain, sab check karta hai (sirf `operationName` wala nahi), taaki koi doosra operation saath mein na ghus jaaye.
  - Unknown fragment, fragment cycle ya koi operation na ho to `null` lautata hai. `null` = band (fail closed).
- Public fields (bina login ke allowed):
  - queries: `health`, `whitelabelCurrent`
  - mutations: `login`, `logout`
  - namespace: `agents.agentLogin`
  - `__typename` hamesha; `__schema` / `__type` sirf jab GraphiQL on ho
- `evaluateOperation(input)`:

```ts
export function evaluateOperation(input: GateInput): GateDecision {
  if (!input.authenticated) {
    if (isPublicOperation(input.document, { allowIntrospection: input.allowIntrospection })) return { allowed: true }
    return { allowed: false, message: input.tokenPresented ? SESSION_REJECTED_MESSAGE : AUTH_REQUIRED_MESSAGE }
  }
  const fields = collectRootFields(input.document)
  if (!fields) return forbidden('this operation')
  for (const field of fields) {
    const rule = ruleForMutation(field)
    if (rule && !callerSatisfies(rule, input)) return forbidden(field.name)
  }
  return { allowed: true }
}
```

**Error messages admin UI ke contract ke hisaab se hain. Doosre codebase mein UI ka error handling check karna:**

| Message | Kab | UI kya karta hai |
|---|---|---|
| `Authentication required` | token bheja hi nahi | session khatam nahi karta |
| `Unauthorized: authentication required` | token bheja par reject | logout karta hai |
| `Session invalid: please log in again` | token version mismatch | logout karta hai |
| `Forbidden: insufficient permissions for <field>` | permission nahi | permission error dikhata hai (regex `/insufficient permissions/i`) |

### 2.2 `graphql/register.ts` (naya; mercurius setup `index.ts` se yahan aaya)

Teen exports:
- `buildRequestContext(request, reply?)`: pehle `index.ts` mein jo context banta tha wahi (whitelabel resolve, `buildAuthContext`, tenant override, loaders), plus `tokenPresented` (Authorization header aaya ya nahi).
- `buildSubscriptionContext(initPayload, upgradeHeaders)`: WebSocket ke liye wahi context. Upgrade request ke headers (Host/Origin) leta hai, unme se `authorization` hata deta hai, phir `connection_init` payload ke headers upar laga deta hai (`payload.headers ?? payload`). Admin UI `graphql-ws` (`graphql-transport-ws` protocol) use karta hai aur `connectionParams` mein `{ headers }` bhejta hai.
- `registerGraphql(app, { emitter, graphiql })`.

Hook aur subscription config:

```ts
subscription: {
  keepAlive: 20000,
  onConnect: async function (this: any, data: { payload?: unknown }) {
    const context = await buildSubscriptionContext(data?.payload, this?.context?.request?.headers)
    return context.user ? context : false   // false = mercurius socket band kar deta hai
  },
},
context: buildRequestContext,
```

```ts
app.after(() => {
  app.graphql.addHook('preExecution', async (_schema, document, context) => {
    const ctx = context as any
    if (ctx.sessionInvalidated && !isLoginOperation(document)) {
      throw new Error('Session invalid: please log in again')
    }
    const decision = evaluateOperation({
      document,
      authenticated: Boolean(ctx.user),
      tokenPresented: Boolean(ctx.tokenPresented),
      permissions: ctx.permissions,
      callerType: ctx.user?.type === 'agent' ? 'agent' : 'admin',
      platformAdmin: ctx.isPlatformAdmin === true,
      allowIntrospection: opts.graphiql,
    })
    if (!decision.allowed) throw new Error(decision.message)
  })
})
```

`index.ts` mein ab sirf: `registerGraphql(app, { emitter: getRedisEmitter(), graphiql: !isProduction })`.

**Port karte waqt dhyan do:**
- mercurius version 16.x par test hua. `preExecution` hook aur `subscription.onConnect` ka signature apne version mein check kar lena.
- `isLoginOperation` pehle se `domains/common/loginOperation.ts` mein tha.

---

## 3. Admin backend: permissions

### 3.1 `domains/common/permissionCheck.ts` (naya)

`hasPermission(perms, domain, action)` `auth.ts` se yahan move hua, taaki bina DB ke unit test ho sake. `auth.ts` ise import karke `export { hasPermission }` se re-export karta hai, isliye purane imports nahi tootte.

Logic same hai:
1. `all:*` sab allow karta hai
2. exact match
3. nested permission ke liye flat permission (`getFlatPermissionsThatGrantNested` from `config/nestedPermissions.ts`)

### 3.2 `domains/common/operationPermissions.ts` (naya)

Rule types:

```ts
type OperationRule =
  | { kind: 'superAdmin' }                                        // sirf platform Super Admin
  | { kind: 'anySession' }                                        // apna account / apni notifications
  | { kind: 'anyOf'; permissions: string[]; adminsOnly?: boolean } // koi ek permission chahiye; adminsOnly = agent nahi
```

- `ROOT_MUTATION_RULES` (60) aur `AGENTS_NAMESPACE_RULES` (25). Poori list patch mein hai.
- Permission naam wahi rakhe jo admin UI apni screens par use karta hai, taaki jo role screen khol sakta hai woh action bhi kar sake.
- `ruleForMutation(field)`: lookup `Object.prototype.hasOwnProperty.call` se hota hai. `Object.hasOwn` nahi, kyunki TS lib es2022 se purani hai, aur `"constructor"` jaise naam match na ho isliye own-property check.
- `callerSatisfies(rule, caller)`: `superAdmin` → `caller.platformAdmin === true`; `adminsOnly` + agent → false; `anyOf` → kisi ek permission par `hasPermission` (permission string ko **aakhri** `:` par split karta hai).

**Sirf platform Super Admin wale:** `assignRole`, `removeRole`, `upsertRole`, `adjustWhitelabelCredit`, `createWhitelabel`, `resetWhitelabelAdminPassword`, `generateSettlement`, `markSettlementSettled`, `exportSettlementsCSV`, `agents.setAgentCredentials`.

**Doosre codebase ke liye zaroori kadam:** apni schema ki saari mutations nikalo, aur har ek ke liye dekho ki resolver khud permission check karta hai ya nahi (`requirePermission`, `hasPermission`, `ensureAgentCanMutate` jaisa kuch). Jo check nahi karti, unhe is table mein daalo. Test `operationPermissions.test.ts` mein `UNGATED_ROOT_MUTATIONS` / `UNGATED_AGENTS_MUTATIONS` lists hain jo har ek ka rule hona check karti hain. Apni list ke hisaab se update karna.

---

## 4. Admin backend: session aur login

### 4.1 `domains/common/adminSession.ts` (naya, DB-free)

```ts
classifyToken(payload): 'agent' | 'admin' | 'unsupported'
//   agent: type === 'agent' aur non-empty agentId
//   admin: type === 'admin' aur sub numeric string
//   baaki sab (player token, purana bina type ka admin token): unsupported

isPlatformAdminRoleName(name)          // lowercase mein 'super' aur 'admin' dono
effectiveRoleNames(homeTenant, roles)  // tenant 'default' nahi to super-admin jaise naam hata do
isAdminAccountUsable({ status, roles }) // status === 'active' && roles.length > 0
decideAdminSession({ tokenVersionClaim, user, roles })
//   -> ok, ya reason: 'user_missing' | 'stale_token' | 'not_active' | 'no_admin_role'
```

### 4.2 `domains/common/auth.ts` → `buildAuthContext` mein badlav

1. `getAuthFromRequest` ke baad: `const tokenKind = classifyToken(base.user); if (tokenKind === 'unsupported') return {}`.
2. Agent flow ki condition: `tokenKind === 'agent' && base.user.agentId`. Baaki agent logic waisa hi hai.
3. Admin flow:
   - `Number(base.user.sub)` finite nahi → `return {}` (pehle `{ user: base.user }` lautata tha).
   - users row select mein `status` bhi.
   - `homeTenant = users.tenant` (khaali ho to `'default'`).
   - `dbRoleNames = effectiveRoleNames(homeTenant, await getUserRoleNames(userIdNum, homeTenant))`.
   - `decideAdminSession(...)`: `stale_token` → `{ sessionInvalidated: true }`; baaki failure → `{}`.
   - `base.user.roles = dbRoleNames` (token ke roles overwrite).
   - `isSuperAdmin = dbRoleNames.some(isPlatformAdminRoleName)`.
   - Super Admin ke result mein `isPlatformAdmin = true`. Return type mein `isPlatformAdmin?: boolean` add.
4. `hasPermission` hata kar `permissionCheck.ts` se import + re-export.

### 4.3 Login: `domains/users/resolvers/mutations.ts` aur `repos/users/usersRepo.ts`

- `findUserByEmailWithRoles` aur fallback select mein `status` add.
- Role check se pehle:

```ts
user.roles = effectiveRoleNames(tenant, user.roles ?? [])
if (!isAdminAccountUsable({ status: user.status, roles: user.roles })) {
  // pehle jaisa failed attempt + audit, aur 'Invalid credentials'
}
```

- Token: `signJwt({ sub: String(user.id), name: user.name, roles: user.roles, type: 'admin', v: tokenVersion })`.

**Asar:** deploy ke baad saare purane admin tokens (bina `type`) reject honge, sabko ek baar login karna padega. Agent tokens mein pehle se `type: 'agent'` tha.

---

## 5. Admin backend: target account check

### 5.1 `domains/common/userTarget.ts` (naya)

```ts
decideUserTarget(caller, target): { ok: true } | { ok: false, reason }
//  target null                          -> not_found
//  caller platform admin                -> ok
//  target.tenant !== caller.tenant      -> other_tenant
//  target ke paas platform Super Admin role (default tenant mein) -> platform_admin
//  target ke paas koi role hai aur (caller agent hai ya mayManageStaff nahi) -> staff_account
//  caller agent aur target uski downline mein nahi -> not_own_player
//  warna ok

callerFromContext(ctx)  // { kind, platformAdmin: ctx.isPlatformAdmin === true, tenant, mayManageStaff: hasPermission(..., 'security.support-admins', 'update') }

assertCanActOnUser(ctx, userId, action)
//  DB se target ka tenant aur roles (getUserRoleNames) padhta hai; agent ke liye
//  PlayerAuthService.canAgentAccessPlayer. not_found/other_tenant -> 'User not found',
//  baaki -> 'Forbidden: insufficient permissions to <action> this user'
```

### 5.2 Kahan lagaya

Id parse aur validate hone ke **turant baad**, aur kuch bhi padhne ya likhne se pehle:

```ts
const idNum = Number(p.data.id)
if (!Number.isFinite(idNum)) throw new Error('Invalid id')
await assertCanActOnUser(ctx, idNum, 'change the status of')
```

- **users resolvers (10):** `setUserDomainBets` (isme `ctx` parameter add karna pada), `setUserBonusAllowed`, `setUserVipTier`, `setUserStatus`, `setRequirePasswordReset`, `setWithdrawalLock`, `updatePlayerRemark`, `forceLogoutUser`, `upsertPlayerLimits`, `adjustWallet`
- **players resolvers (6):** `changePlayerPassword`, `terminatePlayerSessions`, `lockPlayerAccount`, `suspendPlayer`, `blockPlayer`, `unblockPlayer`. Yahan purane `playerAuthService.validateAgentPlayerAccess(...)` se **pehle** laga, aur purana check bhi rakha.

---

## 6. Admin backend: chhote badlav

- **`domains/common/resolvers/index.ts`:** `signedInOnly(resolve)` wrapper (`!ctx?.user` → `null`). `Whitelabel.creditLimit`, `creditUsed`, `creditAvailable`, `creditAlertThreshold`, `sharingRates`, aur naye explicit `settlementBalance*` resolvers par laga. Login page ki branding (`whitelabelCurrent`) chalti rahti hai, par credit figures bina login ke nahi dikhte.
- **`index.ts`:** mercurius register block aur uske imports hata diye, `registerGraphql(...)` call lagaya.

---

## 7. Whitelabel purge script (commit `e57b454f`)

- `domains/common/whitelabelPurgePlan.ts` (pure):
  - `assertPurgeableTenant(id)`: khaali id aur `'default'` refuse.
  - `buildPurgePlan({ tenantColumns, foreignKeys, dependents })`:
    - har tenant table ke liye `DELETE ... WHERE "tenant" = $1 OR "whitelabel_id" = $1` jaisa step
    - dependents (bina tenant column wali tables) ke liye nested `IN (SELECT ...)`
    - order: blocking FK (`NO ACTION`/`RESTRICT`) aur dependent edges se topological sort, children pehle; `CASCADE` aur self-reference ignore
    - loop mile to error
    - identifiers `^[a-z_][a-z0-9_]*$` hone chahiye
    - aakhri step `whitelabels` row
- `scripts/purgeWhitelabel.ts`:
  - schema `information_schema` aur `pg_constraint` se padhta hai
  - `DEPENDENTS` list haath se banayi hai: bonus_*, vip_*, matka_worli_instances, matka_activity_logs, agent_*
  - ek transaction mein chalta hai
  - pehle aur baad doosre tenants ki row counts compare karta hai
  - `--apply` par id dobara type karwata hai
- `package.json`: `"purge:whitelabel": "tsx scripts/purgeWhitelabel.ts"`

**Doosre codebase mein:** `DEPENDENTS` list apni schema ke hisaab se check karo. Woh tables jinme tenant column nahi hai par woh kisi tenant table ki row se judi hain:

```sql
select table_name from information_schema.tables t
where table_schema='public' and table_type='BASE TABLE'
and not exists (select 1 from information_schema.columns c
  where c.table_name=t.table_name and c.column_name in ('tenant','tenant_id','whitelabel_id'));
```

---

## 8. Player backend (user-backend)

| File | Badlav |
|---|---|
| `src/domains/common/authRules.ts` (naya) | `generateOtpCode()`: `crypto.randomInt(1000, 10000)`; `inactiveAccountMessage(status)`; `isPhoneIdentifier(id)` |
| `src/domains/common/attemptLimiter.ts` (naya) | sliding-window limiter, in-memory, bounded (100k keys). `authAttemptLimits`: `countOtpRequest`, `checkOtp`, `countPasswordAttempt`, `clearPasswordAttempts` |
| `src/domains/user/services/authService.ts` | `requestOtp` shuru mein `countOtpRequest`, aur `randomOtp` ki jagah `generateOtpCode`; teeno `verifyOtp` calls `verifyOtpLimited` se; `loginWithPassword` lookup se pehle count aur success par clear; `resetPassword` mein inactive account refuse aur password update ke baad `incrementTokenVersion` |
| `src/index.ts` | `graphiql: process.env.NODE_ENV !== 'production'` |

Limits (15 minute window):
- OTP request: 5 per (phone, tenant, purpose), aur 10 per phone kul. Tenant header caller ke haath mein hai, isliye phone-level cap zaroori hai.
- Galat OTP: 5 per (phone, tenant, purpose). Naya OTP mangne se reset nahi hota. Attempt check se **pehle** count hota hai, taaki parallel guesses limit par na kar sakein.
- Password: 8 per (identifier, tenant). Phone ke alag formats ek hi key mein normalize hote hain.

**Note:** naye files `domains/common/` mein hain, `domains/user/` mein nahi, kyunki root `.gitignore` ka `user/` rule `src/domains/user/` ke andar ki **nayi** files ko ignore kar deta hai. Doosre repo mein bhi yeh check kar lena.

---

## 9. AI ko dene ke liye prompt

Jab patch seedha na lage, AI ko yeh file, `security-fixes.patch` aur doosra repo dekar yeh prompt do:

```text
Is repo mein same security fixes lagane hain jo saath di gayi guide (SECURITY-FIXES-TECHNICAL.md)
aur patch (security-fixes.patch) mein hain. Patch ek doosri copy ke code par bana hai; yeh repo
thoda alag ho sakta hai.

Kaam:
1. Guide ke sections 2–8 padho aur patch mein har file ka poora code dekho.
2. Is repo mein matching files dhundo. Jahan code same hai wahan patch wala code lagao; jahan alag
   hai wahan wahi logic is code ke hisaab se lagao.
3. Section 3.2: is repo ki SAARI GraphQL mutations ki list banao, har resolver check karo ki woh
   khud permission check karta hai ya nahi, aur jo nahi karti unhe operationPermissions.ts ki
   table mein daalo. Mujhe list dikhao ki kaun si mutation kis rule mein gayi.
4. Patch ke saare tests bhi lao (src/**/__tests__, *.test.ts) aur is repo ke hisaab se theek karo.
5. Error message strings bilkul same rakho (section 2.1 table); admin UI unpar depend karta hai.
   Agar is repo ka admin UI alag messages expect karta hai to mujhe batao.
6. Kuch bhi production database ya .env par mat chalao. DB wale tests sirf local copy par.
7. Aakhir mein `npm run build` (dono backends) aur
   `node --import tsx --test <test files>` chalao aur result dikhao.
Commit ya push mat karna jab tak main na kahun.
```

---

## 10. Verify kaise karein

```bash
# admin-backend
cd admin-backend
npm run build                         # plain `tsc --noEmit` mat chalao: shared ke duplicate drizzle-orm se hazaaron false errors aate hain
node --import tsx --test src/domains/common/__tests__/*.test.ts

# integration (sirf LOCAL database copy; production URL kabhi nahi)
AUTH_GATE_TEST_DATABASE_URL=postgresql://postgres@localhost/<local-copy> \
  node --import tsx --test --test-force-exit src/graphql/__tests__/authGate.integration.test.ts

# user-backend
cd ../user-backend
npm run build
node --import tsx --test src/domains/common/attemptLimiter.test.ts src/domains/common/authRules.test.ts
```

Is codebase mein results: admin unit tests 102 pass, integration 18 pass, poora admin suite 358 pass, user-backend 180 pass, dono builds 0 errors.

Haath se check (deploy ke baad):
- bina token `{ whitelabels { id } }` → `Authentication required`
- bina token `mutation { adjustWallet(userId: "1", amount: 1) { __typename } }` → `Authentication required`
- player app ke token se admin API → `Unauthorized: authentication required`
- admin login → panel chale; agent login → agent panel chale
- whitelabel admin se doosre tenant ke user par `setUserStatus` → `User not found`

---

## 11. Deploy ke baad ke side-effects

- Saare admins ko ek baar dobara login karna hoga (token mein ab `type` chahiye).
- Kisi whitelabel mein "Super Admin" naam ka role platform Super Admin nahi maana jayega.
- Jin roles ke paas pehle bina permission ke kuch mutations chalti thi, unhe ab sahi permission chahiye. Kisi staff ko "Forbidden" aaye to uske role mein section 3.2 ki permission add karo.
- GraphiQL production mein band.
- Player OTP aur login par limits lag gayi hain. Bahut zyada try karne par "Too many attempts. Please try again later."

## 12. Jo is round mein nahi hua (doosre repo mein bhi baaki rahega)

- Audit actor ab bhi kai jagah "System" (resolvers `ctx.user.id` padhte hain, token mein `sub` hai)
- Queries (read side) ka central permission check
- `createRBACRole` / `setRBACRolePermissions` mein privilege escalation check
- Force logout ke baad khule WebSocket ko band karna
- Limiter ko Redis par le jaana (multi-process aur restart ke liye), aur IP rate limit
- Player `changePassword` par token version badhana
- Admin aur player ka `JWT_SECRET` alag karna (`PAYMENT_CREDENTIALS_KEY` pehle set karke)
