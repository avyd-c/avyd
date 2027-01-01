# Nginx

<div dir="rtl">

## مسیریابی

- `/api/*` → backend:5000 (پیشوند `/api` حذف می‌شود via rewrite).
- `/*` → frontend:3000.

## نکات محوری

- بک‌اند هیچ پیشوند `/api` ندارد.
- `set $upstream_backend` در سطح server است و بنابراین **قبل از** `rewrite ... break`
  هر location اجرا می‌شود.
- Upstreamها در زمان درخواست resolve می‌شوند (`resolver 127.0.0.11`).
- `nginx/nginx.conf` یک template است: هر دو استک آن را به
  `/etc/nginx/templates/default.conf.template` mount میکنند و image رسمی nginx
  هنگام راه‌اندازی با envsubst می‌نویسد. مقصد بک‌اند از `BACKEND_PORT` می‌آید
  (در prod برابر `PORT` است، پیش‌فرض 5000) — تغییر `PORT` مسیر `/api/*` را هم تغییر
  می‌دهد (issue #45). پورت dev ثابت 5000 است.
- همهٔ `location`ها در `nginx/snippets/proxy-locations.conf` هستند؛ هم server
  HTTP و هم server TLS همان snippet را include می‌کنند تا از هم جدا نیفتند.
  `resolver` و `map` در فایل‌های سطح server می‌مانند (http context)، و
  `set $upstream_backend` هم چون `${BACKEND_PORT}` دارد در خود template است:
  envsubst فقط فایل‌های زیر `/etc/nginx/templates` را render می‌کند، نه snippet را.
- TLS پیش‌فرض خاموش است: `nginx.conf` فقط `listen 80` دارد و رفتار استک فعلی
  تغییری نمی‌کند. نسخهٔ TLS در `nginx/nginx-tls.conf` است و فقط وقتی انتخاب می‌شود
  که `NGINX_CONF_FILE=nginx-tls.conf` باشد و گواهی‌ها در `nginx/tls/` موجود باشند
  (#22/#25/#50/#214).
- پورت 443 فقط با overlay اختیاری `docker-compose.tls.yml` منتشر می‌شود؛ در حالت HTTP
  هیچ پورت اضافه‌ای رزرو نمی‌شود. این مسیر فقط production است و استک dev
  (`docker-compose.dev.yml`) HTTP-only می‌ماند.

## TLS (اختیاری) — #214

تصمیم: TLS در همان Nginx و با گواهی Let's Encrypt تمام می‌شود (بدون load balancer
جداگانه). سرور catch-all روی HTTP (میزبان‌های localhost/IP) همچنان کامل سرو می‌شود
تا smoke دیپلوی روی HTTP سبز بماند؛ HSTS فقط بعد از اولین پاسخ HTTPS مرورگر را به
HTTPS ارتقا می‌دهد (`Strict-Transport-Security` روی server ‏443). فقط میزبان‌های
کانونی ریدایرکت می‌شوند (سئو): در `nginx-tls.conf`،‏ `avyd.ir` روی پورت 80 و
`www.avyd.ir` روی هر دو پورت با `308` به `https://avyd.ir` با حفظ مسیر و query
می‌روند؛ در `nginx.conf` (بدون TLS) فقط `www` با `301` و همان scheme به apex
می‌رود. پنل ادمین (`/admin/`) هدر `X-Robots-Tag: noindex, nofollow` را از سرویس
ادمین (`admin/nginx-admin.conf`) می‌گیرد؛ حفاظت داده در گاردهای بک‌اند است.

`trustProxy` روی ۱ می‌ماند (`src/fastify-options.ts`): Nginx همان یک hop است، با یا
بدون TLS؛ آن را تغییر ندهید.

### فعال‌سازی

1. DNS دامنه باید از قبل به این میزبان اشاره کند. گواهی را روی میزبان بگیرید:

   ```bash
   sudo certbot certonly --standalone -d avyd.ir -d www.avyd.ir
   ```

2. گواهی را در `nginx/tls/` کپی کنید (این پوشه در git نیست؛ فقط README آن tracked است):

   ```bash
   sudo install -m 644 /etc/letsencrypt/live/avyd.ir/fullchain.pem nginx/tls/fullchain.pem
   sudo install -m 600 /etc/letsencrypt/live/avyd.ir/privkey.pem  nginx/tls/privkey.pem
   ```

3. در root `.env` این‌ها را تنظیم کنید (فایل را commit نکنید):

   ```dotenv
   NGINX_CONF_FILE=nginx-tls.conf
   NGINX_TLS_PORT=8443        # پورت میزبان برای 443؛ برای https:// بدون :8443 مقدار 443
   COOKIE_SECURE=true
   COOKIE_SAMESITE=lax
   # COOKIE_DOMAIN دامنهٔ واقعی باشد، نه localhost
   ```

   `NGINX_TLS_PORT` فقط پورت منتشرشده روی میزبان است (در `docker-compose.tls.yml`)؛
   اگر 8443 اشغال باشد عوضش کنید. `COOKIE_SECURE=true` بدون HTTPS کوکی را به کلاینت
   نمی‌رساند، پس فقط همراه TLS. `scripts/preflight.sh` مقدار `NGINX_CONF_FILE` را
   اعتبارسنجی می‌کند، در حالت TLS وجود `fullchain.pem` و `privkey.pem` را می‌خواهد و
   `COOKIE_SECURE=true` بدون TLS را هشدار می‌دهد.

4. Nginx و backend را دوباره بالا بیاورید (overlay پورت 443 را اضافه می‌کند):

   ```bash
   docker compose -f docker-compose.yml -f docker-compose.tls.yml up -d nginx backend
   ```

   یا `./scripts/deploy.sh prod` که وقتی `NGINX_CONF_FILE=nginx-tls.conf` باشد
   `docker-compose.tls.yml` را خودش اضافه می‌کند.

### تمدید گواهی

```bash
sudo certbot renew
sudo install -m 644 /etc/letsencrypt/live/avyd.ir/fullchain.pem nginx/tls/fullchain.pem
sudo install -m 600 /etc/letsencrypt/live/avyd.ir/privkey.pem  nginx/tls/privkey.pem
docker compose exec nginx nginx -s reload
```

### Smoke

```bash
# HTTP همچنان سرو می‌شود (smoke دیپلوی):
curl -fsS http://127.0.0.1:8080/api/health/ready

# TLS (با IP/گواهی واقعی -k لازم است؛ با دامنهٔ واقعی حذفش کنید):
curl -k https://127.0.0.1:8443/api/health/ready

# round-trip کوکی: login کوکی را set می‌کند و /auth/me با همان کوکی جواب می‌دهد.
# --resolve نام دامنه را به 127.0.0.1 نگاشت می‌کند (بدون /etc/hosts) تا هم
# COOKIE_DOMAIN و هم گواهی با همان دامنهٔ واقعی جور باشند؛ با گواهی self-signed
# -k هم اضافه کنید.
curl --resolve avyd.ir:8443:127.0.0.1 -c /tmp/avyd-cookies.txt \
  -H 'Content-Type: application/json' \
  -d '{"phonenumber":"09xxxxxxxxx","password":"PASSWORD"}' \
  https://avyd.ir:8443/api/auth/login-with-password
curl --resolve avyd.ir:8443:127.0.0.1 -b /tmp/avyd-cookies.txt \
  https://avyd.ir:8443/api/auth/me
```

اگر login جواب داد ولی `/auth/me` 401 شد، کوکی ذخیره نشده است: `COOKIE_SECURE`،
`COOKIE_SAMESITE` و دامنه/گواهی را بررسی کنید.

### بازگشت (rollback)

```dotenv
NGINX_CONF_FILE=nginx.conf   # یا خط را حذف کنید
COOKIE_SECURE=false
```

```bash
docker compose up -d nginx backend
```

volumeهای داده (`postgres-data`، `redis-data`، `uploads-data`) دست‌نخورده‌اند؛
هیچ مهاجرت یا پاک‌سازی لازم نیست. گواهی‌ها می‌توانند در `nginx/tls/` بمانند (در
حالت HTTP خوانده نمی‌شوند).

> `.env` خارج از git است: rollback خودکار deploy (که به commit برمی‌گردد) نمی‌تواند
> `NGINX_CONF_FILE` یا `COOKIE_SECURE` را برگرداند. این دو را دستی به حالت HTTP برگردانید،
> وگرنه nginx با قالب TLS و بدون گواهی بالا نمی‌آید یا کوکی‌ها روی http از بین می‌روند.
>
> توجه: اگر `NGINX_CONF_FILE` در shell فعلی export شده باشد، همان مقدار بر `.env` مقدم
> است (deploy/rollback/preflight اول shell را می‌خوانند)؛ برای برگشت به HTTP آن را هم
> `unset NGINX_CONF_FILE` کنید.

## به‌روزرسانی

- مسیر جدید → `nginx/snippets/proxy-locations.conf` (هم HTTP و هم TLS آن را می‌بینند).
- تنظیمات سطح server (resolver، map، TLS) → `nginx/nginx.conf` و `nginx/nginx-tls.conf`.
- template را مستقیم `nginx -t` نکنید؛ ابتدا با
  `BACKEND_PORT=5000 envsubst '${BACKEND_PORT}' < nginx/nginx.conf` render کنید
  (snippet را هم باید در `/etc/nginx/snippets` mount کنید).

</div>
