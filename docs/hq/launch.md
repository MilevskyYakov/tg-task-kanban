# Запуск HQ на сервере

Запущено 30.11.2026 на `kairos-crm`, релиз `releases/hq-6db7daf` (образ `tasca:hq-6db7daf`). Миграций у HQ нет. Polling-приёмник на время переключения останавливался и запускался снова.

## Вход

Ссылка `https://t.me/tasca_app_bot?startapp=hq` или путь `/hq`. В браузере: написать боту `/hq`, открыть кнопку «Открыть HQ» (одноразовая ссылка на 10 минут), дальше `https://tasca.kairos-ai.ru/hq` открывается 7 дней без входа. Видит только `HQ_OWNER_USER_ID`, остальным 404. Если в адресе есть `?startapp=...` (переход из HQ к задаче), он важнее параметра запуска Telegram.

## Vault на сервере

- Копия: `/opt/tg-task-kanban/hq-vault`, sparse checkout только `*.md` (без PDF, документов и `.obsidian`), `--depth 1`.
- Доступ: deploy key только на чтение `/root/.ssh/gerda_hq_readonly`, в GERDA2.0 назван `tasca-hq-vault-readonly (kairos-crm)`.
- Обновление: [`ops/hq-vault-sync.sh`](../../ops/hq-vault-sync.sh) из crontab root раз в 15 минут, лог `/var/log/hq-vault-sync.log`. Перезапуск приложения не нужен: Vault читается при каждом открытии HQ.
- Compose монтирует `./hq-vault` в контейнер как `/vault:ro`. Папка в `.gitignore` и `.dockerignore`.

Первичная настройка (если копию нужно пересоздать):

```bash
cd /opt/tg-task-kanban
export GIT_SSH_COMMAND='ssh -i /root/.ssh/gerda_hq_readonly -o IdentitiesOnly=yes'
git clone -q --depth 1 --filter=blob:none --no-checkout git@github.com:MilevskyYakov/GERDA2.0.git hq-vault
cd hq-vault && git sparse-checkout set --no-cone '*.md' '!/.obsidian/' '!/.trash/' && git checkout -q main && chmod -R o+rX .
```

## Переменные

В `.env`: `HQ_OWNER_USER_ID=1` (`users.id` владельца), `HQ_VAULT_PATH=/vault`. Остальные HQ-переменные из `.env.example` имеют значения по умолчанию.

## Выпуск новой версии

Как и прежние релизы: исходники в `releases/<имя>/source`, `docker build`, копии `compose.yaml` и `.env` и `pg_dump` в каталог релиза, замена `image:` в `compose.yaml`, остановка приёмника, `docker compose -p tg-task-kanban up -d --no-deps --no-build --wait app`, запуск приёмника, проверки:

```bash
curl --fail http://127.0.0.1:2240/health
curl -s -o /dev/null -w '%{http_code}\n' https://tasca.kairos-ai.ru/api/hq/overview   # без сессии: 404
```

## Откат

Вернуть `compose.before.yaml` и `env.before` из каталога релиза и выполнить `docker compose -p tg-task-kanban up -d --no-deps --no-build app`. Чтобы только выключить HQ, достаточно убрать `HQ_OWNER_USER_ID` из `.env` и перезапустить app. Данные Таски HQ не меняет, кроме быстрых действий, которые пишутся в аудит как обычные правки.

## Известные ограничения

- `Я/Цели/Найм` в Vault — симлинк на `~/Projects/Карьера`, у которой нет remote. На сервере направление «Найм» показывается как проект «Найм — удалённая работа» без `hq_name` и следующего шага.
