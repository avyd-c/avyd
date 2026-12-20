# CI/CD (GitHub Actions)

<div dir="rtl">

دو workflow در `.github/workflows/`:

| workflow | فایل | اجرا | کار |
| --- | --- | --- | --- |
| **CI** | `ci.yml` | هر push به `main`/`develop`، هر pull request، اجرای دستی | lint → test → build سه پکیج Node + همهٔ harnessهای `scripts/tests` + build سه image تولیدی |
| **Deploy** | `deploy.yml` | فقط بعد از **CI سبز** روی push به `main` (و فقط اگر همان commit هنوز نوک `main` باشد)، یا اجرای دستی | SSH به سرور، checkout همان commit، اجرای `scripts/deploy.sh`، smoke `/admin/`، rollback خودکار در شکست |

`mobile/` عمداً در CI نیست (Flutter روی runner نصب نیست)؛ دروازهٔ آن دستی است:
`cd mobile && flutter analyze && flutter test`. دروازهٔ دستی محلی همچنان در
`AGENTS.md` §11 و [`quality.md`](./quality.md) است.

---

## ۱. CI

همهٔ jobها روی `ubuntu-24.04` اجرا می‌شوند؛ jobهای Node (`Backend`، `Frontend`،
`Admin`) با Node `22` (همان base ایمیج‌ها) و `npm@11` اجرا
می‌شوند. ارتقای npm اجباری است: lockfileها با npm 11 ساخته شده‌اند و npm 10 که
همراه Node 22 می‌آید `npm ci` را رد می‌کند (کامنت `backend/Dockerfile`).

| job | فرمان‌ها |
| --- | --- |
| `Backend` | `npx prisma generate` · `npx eslint "{src,apps,libs,test}/**/*.ts"` (بدون `--fix`) · `npm test -- --ci` · `npm run build` |
| `Frontend` | `npm run lint` · `npm run test` · `npm run build` با `NEXT_PUBLIC_API_URL=/api` |
| `Admin` | `npm run lint` · `npm run test` · `npm run build` با `VITE_API_URL=/api` |
| `Scripts` | همهٔ `scripts/tests/*.sh` با `bash`؛ harnessها ماک هستند (بدون استک زنده، deploy واقعی یا شبکه) و چند تا فقط `docker compose config` را render می‌کنند |
| `Docker images` | `docker compose -f docker-compose.yml config --quiet`، `docker compose -f docker-compose.dev.yml --env-file docker-compose.dev.env config --quiet` و `build backend frontend admin` — همان build ای که deploy اجرا می‌کند |
| `CI success` | gate نهایی؛ فقط اگر هر پنج job `success` باشند سبز می‌شود |

نکته‌ها:

- jobها به PostgreSQL/Redis نیاز ندارند؛ اسپک‌های بک‌اند unit هستند و
  `prisma generate` به دیتابیس وصل نمی‌شود.
- `images` متغیرهای `:?` کامپوز را با مقدار موقت پر می‌کند؛ آن‌ها فقط runtime
  هستند و در build خوانده نمی‌شوند.
- برای branch protection فقط یک check لازم است: **`CI success`**.
- `concurrency` هر push جدید را جایگزین اجرای قدیمی همان branch می‌کند.

---

## ۲. Deploy

### شرط اجرا

- `workflow_run`: CI با نتیجهٔ `success` برای یک **push** روی `main` تمام شود.
  PR هرگز deploy نمی‌کند و CI قرمز هرگز deploy نمی‌کند.
- **guard تازگی (#472):** برای اجرای خودکار، همان commitی که CI رویش سبز شده
  با نوک فعلی `main` مقایسه می‌شود؛ اگر بعد از آن push جدیدتری آمده باشد، deploy
  رد می‌شود. دو اجرای CI روی دو push می‌توانند خارج از ترتیب تمام شوند و deploy
  قدیمی آخر از همه اجرا شود و deploy جدیدتر و `.git/avyd-last-good-sha` را
  بازنویسی کند. `workflow_dispatch` این guard را ندارد و عمداً می‌تواند یک ref
  قدیمی را deploy کند.
- `workflow_dispatch`: دکمهٔ دستی برای redeploy یا انتشار یک commit/tag قدیمی.
- `concurrency: deploy-production` با `cancel-in-progress: false` — دو deploy
  هرگز هم‌زمان اجرا نمی‌شوند و deploy نیمه‌کاره لغو نمی‌شود.

### چه اتفاقی می‌افتد

1. secretها بررسی می‌شوند (`DEPLOY_*`)؛ نبودِ هرکدام job را با پیام گویا fail می‌کند.
2. commit هدف checkout و SHA آن تأیید می‌شود (برای `workflow_run` باید دقیقاً
   همان `head_sha` باشد که CI رویش سبز شده).
3. روی سرور، در `DEPLOY_PATH`:
   - `git fetch --prune origin` و اثبات وجود commit **قبل از** دست‌زدن به tree؛
   - اگر tree کثیف باشد، deploy متوقف می‌شود (همان قاعدهٔ `deploy.sh` برای prod)؛
   - `git checkout --detach <sha>` — commit مستقر صریح و بدون ابهام است؛
   - `DEPLOY_PROFILE=server-staging ./scripts/deploy.sh prod` (این سرور staging است؛
     تنظیمات مخصوص production مثل sandbox زرین‌پال فقط warn می‌دهند) — preflight،
     `up -d --build`، انتظار محدود health و چهار smoke موجود در اسکریپت؛
   - smoke پنجم که `deploy.sh` پوشش نمی‌دهد: `GET /admin/` باید `200` بدهد
     (پورت از Docker گرفته می‌شود، نه از `$NGINX_PORT`)؛
   - SHA موفق در `.git/avyd-last-good-sha` ثبت می‌شود.
4. در شکست deploy یا smoke `/admin/`: `./scripts/rollback.sh prod <last-good>`
   خودکار اجرا می‌شود. اگر خود rollback هم شکست بخورد، job با پیام
   `ROLLBACK FAILED` قرمز می‌ماند و بازیابی انسانی لازم است.
5. خلاصهٔ job (commit و trigger) در `GITHUB_STEP_SUMMARY` نوشته می‌شود.

### guard تازگی (#472)

job `guard` فقط برای `workflow_run` اجرا می‌شود و `main` را checkout می‌کند، نه
commit هدف را (هدف ممکن است خود `scripts/deploy-staleness.sh` را نداشته باشد).
نوک `main` با `gh api repos/<owner>/<repo>/commits/main` خوانده می‌شود و
`scripts/deploy-staleness.sh <target> <tip>` تصمیم را می‌گیرد:

| خروجی | معنی |
| --- | --- |
| `0` | هدف همان نوک فعلی `main` است؛ deploy خودکار ادامه می‌دهد |
| `75` | هدف نوک `main` نیست؛ `stale=true` می‌شود و job `deploy` اجرا نمی‌شود |
| `2` | آرگومان گم یا SHA نامعتبر (نه ۴۰ کاراکتر lowercase hex)؛ مثل ۷۵ رد می‌شود |

خروجی اسکریپت با `tee -a "$GITHUB_STEP_SUMMARY"` در خلاصهٔ job ثبت می‌شود؛ در
اجرای ردشده خطی مثل
`SKIP: target 1a2b3c4 is not the current main tip (5d6e7f8) - an older deploy would overwrite a newer one`
با هر دو SHA کوتاه دیده می‌شود. هر خروجی غیر از `0` (حتی وقتی نوک `main` خوانده
نمی‌شود) به معنی `stale=true` است: شکست در خواندن، هرگز به deploy تبدیل نمی‌شود.
در `workflow_dispatch` این job `skipped` است و چون `deploy` هم `needs: [guard]`
دارد و هم `always()`، دکمهٔ دستی همچنان کار می‌کند.

`environment: production` روی job تنظیم است. اگر در Settings → Environments
برای `production` reviewer اجباری تعریف شود، deploy خودکار **قبل از اجرا** منتظر
تأیید می‌ماند؛ بدون reviewer، به‌محض سبز شدن CI اجرا می‌شود.

### Secretهای لازم

همه در **Settings → Secrets and variables → Actions** (سطح repository) تعریف شوند:

| نام | مقدار |
| --- | --- |
| `DEPLOY_HOST` | دامنه یا IP سرور |
| `DEPLOY_USER` | کاربر SSH که مالک checkout است و می‌تواند `docker compose` اجرا کند |
| `DEPLOY_PATH` | مسیر مطلق checkout روی سرور، بدون فاصله (مثل `/srv/avyd`) |
| `DEPLOY_SSH_KEY` | کلید خصوصی ed25519 مخصوص CD (کل محتوای فایل) |
| `DEPLOY_KNOWN_HOSTS` | خروجی `ssh-keyscan -p <port> <host>` — pin کردن host key، نه TOFU (برای پورت غیر ۲۲، قالب `[host]:port` در خروجی حفظ شود) |
| `DEPLOY_PORT` | اختیاری؛ پیش‌فرض `22` |

```bash
# ساخت کلید مخصوص CD (بیرون از مخزن، روی ماشین خودتان)
ssh-keygen -t ed25519 -C 'avyd-cd' -f ~/.ssh/avyd-cd -N ''
# کلید عمومی را در authorized_keys کاربر سرور اضافه کنید
ssh-copy-id -i ~/.ssh/avyd-cd.pub user@host     # یا دستی در ~/.ssh/authorized_keys

# ثبت secretها
gh secret set DEPLOY_HOST        --repo avyd-c/avyd --body 'host'
gh secret set DEPLOY_USER        --repo avyd-c/avyd --body 'user'
gh secret set DEPLOY_PATH        --repo avyd-c/avyd --body '/srv/avyd'
gh secret set DEPLOY_PORT        --repo avyd-c/avyd --body '22'
gh secret set DEPLOY_SSH_KEY     --repo avyd-c/avyd < ~/.ssh/avyd-cd
ssh-keyscan -p 22 host | gh secret set DEPLOY_KNOWN_HOSTS --repo avyd-c/avyd
# اگر پورت غیر ۲۲ است: ssh-keyscan -p <port> <host> | gh secret set ...
```

پیش‌نیازهای سرور (همان چیزهایی که deploy دستی امروز لازم دارد):

- checkout کامل مخزن در `DEPLOY_PATH` (نه clone سطحی) با remoteی که `git fetch` را
  مجاز می‌کند. مخزن عمومی است، پس remote HTTPS بدون credential کار می‌کند. اگر
  checkout با remote SSH کلون شده، سرور خودش باید کلید دسترسی داشته باشد؛
  `DEPLOY_SSH_KEY` فقط مسیر runner → سرور است و به `git fetch` کمک نمی‌کند.
- فایل `.env` ریشهٔ checkout، مطابق `.env.sample` و بدون placeholder
  (`scripts/preflight.sh` این را در همان deploy بررسی می‌کند).
- Docker + Docker Compose، و کاربر SSH عضو گروه `docker`.
- `curl` برای smoke.

**ترتیب راه‌اندازی:** اول secretها را ثبت کنید، بعد این تغییرات را merge کنید.
اگر Deploy با پیام secret گم‌شده fail شد، secret را اضافه و همان run را
Re-run کنید.

---

## ۳. Branch protection (توصیه)

GitHub چک‌های اجباری را روی **pull request** اعمال می‌کند، نه روی push مستقیم. دو
حالت سازگار:

| حالت | تنظیم | نتیجه |
| --- | --- | --- |
| **direct-merge فعلی** | فقط Force-push را ممنوع کنید | push مستقیم به `main` مجاز است؛ اگر CI قرمز شود، `Deploy` اجرا نمی‌شود ولی `main` قرمز می‌ماند |
| **PR اجباری (سخت‌گیرانه‌تر)** | Require a pull request + Require status checks → `CI success` + Require branches up to date | هیچ commitی بدون CI سبز وارد `main` نمی‌شود؛ اما `.opencode/commands/next-issue.md` و `next-batch.md` باید PR باز کنند، نه merge مستقیم |

حالت دوم برای تیمی که چند نفر/عامل دارد بهتر است، ولی جریان issue فعلی
direct-merge است؛ قبل از روشن کردنش، commandها را به PR تغییر دهید. در هر دو
حالت `Deploy` فقط بعد از `CI success` روی push به `main` اجرا می‌شود.

> امروز تنها branch مخزن `main` است و `develop` وجود ندارد؛ trigger CI برای
> `develop` از قبل گذاشته شده تا اگر ساخته شد، خودکار پوشش داده شود.

---

## ۴. Rollback

| حالت | کار |
| --- | --- |
| deploy خودکار شکست خورد | workflow خودش `scripts/rollback.sh` را روی `.git/avyd-last-good-sha` اجرا می‌کند |
| نیاز به بازگشت دستی | `Deploy → Run workflow` با `ref` = SHA/تگ سالم قبلی |
| روی خود سرور | `./scripts/rollback.sh prod <good-sha>` |

محدودیت‌ها:

- rollback فقط **کد و image** را برمی‌گرداند؛ `postgres-data`، `redis-data` و
  `uploads-data` دست‌نخورده می‌مانند.
- migrationها forward-only هستند؛ اگر deploy بد schema را تغییر داده باشد،
  image قدیمی ممکن است schema جدید را نفهمد. در آن حالت restore از
  [`backup-restore.md`](./backup-restore.md) لازم است.
- `.git/avyd-last-good-sha` مال pipeline است؛ روی checkoutهایی که هرگز با CD
  deploy نشده‌اند وجود ندارد و fallback همان `HEAD` است.

---

## ۵. محدودیت‌های شناخته‌شده

- **mobile در CI نیست.** `flutter analyze`/`flutter test`/`flutter build apk`
  دستی می‌مانند.
- **بدون image registry.** سرور از سورس build می‌کند (همان `docker compose
  up -d --build`)؛ imageها جایی push نمی‌شوند.
- **build فرانت به شبکهٔ Google Fonts وابسته است** (`next/font/google` برای
  Vazirmatn). runnerهای GitHub دسترسی دارند، ولی قطعی موقت egress می‌تواند
  `Frontend` را قرمز کند؛ retry معمولاً کافی است.
- **checkout سرور بعد از deploy در حالت detached HEAD است** و بعد از یک rollback
  خودکار ممکن است روی branch `rollback/<sha>` باشد. `scripts/update.sh`
  برای hostهایی است که با CD مدیریت نمی‌شوند؛ روی سرور CD، منبع تغییر
  workflow است، نه `git pull` دستی.
- **TLS اختیاری است** (`nginx/nginx-tls.conf` + `docker-compose.tls.yml`)؛ پیش‌فرض HTTP است و
  صدور گواهی/DNS باقی مانده. deploy فقط وقتی overlay را می‌آورد که
  `NGINX_CONF_FILE=nginx-tls.conf` باشد.
- **بدون migration جداگانه.** backend container خودش `prisma migrate deploy`
  را در CMD اجرا می‌کند (همان رفتار امروز).

---

## ۶. عیب‌یابی

| نشانه | علت محتمل | کار |
| --- | --- | --- |
| `Backend` در `npm ci` fail می‌شود | npm قدیمی‌تر از ۱۱ | job خودش npm@11 نصب می‌کند؛ cache یا image سفارشی را بررسی کنید |
| `Frontend` در `next build` با `next/font` fail می‌شود | دسترسی نداشتن به `fonts.googleapis.com`/`fonts.gstatic.com` | Re-run؛ اگر تکرار شد، فونت را داخل مخزن vendoring کنید (تصمیم جدا) |
| Deploy: خودکار اجرا نشد و در summary خطی با `SKIP` هست | commit CI دیگر نوک `main` نیست (push جدیدتر آمده) | طبیعی است؛ برای همان نسخه `Deploy → Run workflow` با `ref` همان SHA |
| Deploy: `Repository secret ... is missing` | secret ثبت نشده | secret را اضافه و run را Re-run کنید |
| Deploy: `Permission denied (publickey)` | کلید/کاربر/پورت غلط | `DEPLOY_SSH_KEY`، `DEPLOY_USER`، `DEPLOY_PORT` و `authorized_keys` را بررسی کنید |
| Deploy: `Host key verification failed` | `DEPLOY_KNOWN_HOSTS` قدیمی یا پورت نادرست | `ssh-keyscan -p <port> <host>` تازه را دوباره ثبت کنید |
| Deploy: `the server checkout is dirty` | کسی روی سرور فایل tracked را تغییر داده | تغییرات را commit/stash کنید یا عمداً دور بریزید؛ pipeline خودش پاک نمی‌کند |
| Deploy: `could not resolve the published nginx port` | استک بالا نیست یا nginx publish نمی‌کند | لاگ `docker compose ps` و `scripts/deploy.sh` روی سرور |
| Deploy: `GET /admin/ returned ...` | admin unhealthy یا base اشتباه | لاگ `docker compose logs admin`؛ سپس rollback خودکار بررسی شود |
| `ROLLBACK FAILED` | preflight/health در rollback هم شکست خورد | دستی روی سرور: `./scripts/rollback.sh prod <sha>` و خواندن گزارش |

مرجع کامل runbook و triage: [`deployment.md`](./deployment.md) و
[`.opencode/skills/deploy/SKILL.md`](../../.opencode/skills/deploy/SKILL.md).

## به‌روزرسانی

- job/trigger جدید → همین سند + `quality.md` + `AGENTS.md` §10
- secret جدید → جدول §۲ همین سند
- تغییر در رفتار deploy → `scripts/deploy.sh` + `.opencode/skills/deploy/SKILL.md`

</div>
