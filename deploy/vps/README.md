# Zhetysu Go на своём сервере (VPS)

Всё работает на одном сервере: API, база Postgres, Redis, админка и страницы политики. HTTPS Caddy получает сам.

## Что нужно

- VPS с Ubuntu 24.04: 2 ядра, 2–4 ГБ памяти, 20+ ГБ диска.
- Домен, например `zhetysugo.kz`. У продавца домена три записи типа A, все на IP сервера:
  - `zhetysugo.kz`: страницы политики;
  - `api.zhetysugo.kz`: сервер приложения;
  - `admin.zhetysugo.kz`: админка.

## Первый запуск

1. Зайти на сервер: `ssh root@IP_СЕРВЕРА`
2. Поставить всё одной командой:
   ```
   curl -fsSL https://raw.githubusercontent.com/AltynbekBlessRnG/TaxiVillage/main/deploy/vps/setup.sh | bash
   ```
   Скрипт ставит Docker, закрывает лишние порты, включает автообновления безопасности и ночные бэкапы, сам придумывает пароли.
3. Открыть настройки: `nano /opt/zhetysugo/deploy/vps/.env`. Вписать адреса (`API_HOST`, `ADMIN_HOST`, `DOCS_HOST`), токен Telegram-бота, ключ Mobizon и пароль для аккаунтов проверки магазинов.
4. Запустить: `/opt/zhetysugo/deploy/vps/deploy.sh`
5. Создать админа:
   ```
   cd /opt/zhetysugo/deploy/vps
   docker compose exec -e ADMIN_PHONE='+7...' -e ADMIN_PASSWORD='...' backend node scripts/create-admin.js
   ```
6. Создать аккаунты для проверки в Play и App Store:
   ```
   docker compose exec backend node scripts/provision-app-review-users.js
   ```

## Обновить

```
/opt/zhetysugo/deploy/vps/deploy.sh
```
Берёт свежий `main`, пересобирает и перезапускает. Новые миграции базы применяются сами при старте.

## Если что-то не работает

```
cd /opt/zhetysugo/deploy/vps
docker compose ps                         # что запущено
docker compose logs --tail=100 backend    # ошибки сервера
docker compose restart backend            # перезапустить сервер
reboot                                    # перезагрузить машину, всё поднимется само
```

## Бэкапы

Каждую ночь в 03:30 база и фото сохраняются в `/opt/zhetysugo/deploy/vps/backups`, хранятся 14 дней. Если умрёт диск, они пропадут вместе с сервером, поэтому раз в неделю забирайте копию к себе на ноутбук:

```
./deploy/vps/pull-backups.sh root@IP_СЕРВЕРА
```

Восстановить базу из копии:

```
cd /opt/zhetysugo/deploy/vps
docker compose exec -T postgres sh -c 'pg_restore --clean --if-exists -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < backups/db-ДАТА.dump
```
