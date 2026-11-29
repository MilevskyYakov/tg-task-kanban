# Запуск HQ на сервере

Выполнять после мёрджа PR с HQ и по общему [release runbook](../release-runbook.md): backup, миграции и polling не меняются. Новых миграций у HQ нет.

## 1. Vault на сервере

HQ читает копию GERDA2.0 только на чтение. Compose монтирует `./hq-vault` в контейнер как `/vault:ro`. Папка в `.gitignore` и `.dockerignore`, в образ не попадает.

```bash
cd /opt/tg-task-kanban
# deploy key только на чтение, добавленный в GitHub → GERDA2.0 → Settings → Deploy keys
ssh-keygen -t ed25519 -N '' -f ~/.ssh/gerda_readonly -C hq-vault
GIT_SSH_COMMAND='ssh -i ~/.ssh/gerda_readonly -o IdentitiesOnly=yes' \
  git clone --depth 1 git@github.com:MilevskyYakov/GERDA2.0.git hq-vault
chmod -R o+rX hq-vault   # контейнер работает от пользователя node
```

Обновление раз в 15 минут (crontab пользователя, который делал clone):

```cron
*/15 * * * * cd /opt/tg-task-kanban/hq-vault && GIT_SSH_COMMAND='ssh -i ~/.ssh/gerda_readonly -o IdentitiesOnly=yes' git pull --ff-only -q && chmod -R o+rX .
```

Перезапуск приложения после pull не нужен: Vault читается при каждом открытии `/hq`.

## 2. Переменные

```bash
docker compose exec -T db psql -U task -d task -Atc \
  "select id, first_name, username from users where telegram_id = <твой telegram id>"
```

В `.env` дописать (остальные HQ-переменные из `.env.example` можно не трогать):

```
HQ_OWNER_USER_ID=<id из запроса>
HQ_VAULT_PATH=/vault
```

## 3. Deploy и проверка

```bash
docker compose build && docker compose up -d app
curl --fail http://127.0.0.1:2240/health
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:2240/api/hq/overview   # без сессии: 404
```

Открыть Таску из Telegram, перейти на `/hq`. Проверить: сводка и «Сейчас» совпадают с задачами, внизу «Vault» без ошибки, цель месяца на месте, одно действие (например, «Перенести») появилось в истории задачи.

## Откат

Убрать `HQ_OWNER_USER_ID` из `.env` и выполнить `docker compose up -d app`: раздел снова отдаёт 404. Данные Таски HQ не меняет, кроме быстрых действий, которые пишутся в аудит как обычные правки.

## Перед запуском в Vault

- Разметка направлений (`taska:`, `hq_*`) должна быть закоммичена и запушена в GERDA2.0, иначе серверная копия её не увидит.
- `Я/Цели/Найм` локально — симлинк на `~/Projects/Карьера`, в Git страницы `Найм.md` нет. На сервере направление «Найм» превратится в обычный проект «Найм — удалённая работа» без `hq_name` и следующего шага.
