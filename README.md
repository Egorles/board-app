# personal-board-app

Личная доска-приложение (PWA без сборки): быстрые записи и просмотр задач доски Personal в личном GitHub с телефона и компьютера. Чистый HTML + `app.js`, данные берёт из GitHub Projects через токен, работает офлайн через service worker.

## Локальный запуск

```bash
npm install     # только для тестов (playwright-core)
make dev        # статический сервер на http://localhost:8080
make test       # браузерные тесты на моках, без GitHub
```

## Эксплуатация

| | |
| --- | --- |
| Где живёт | GitHub Pages, `https://egorles.github.io/board-app/` (репозиторий `Egorles/board-app`, публикуется ветка `main`, корень `/`) |
| Служба | нет: статические файлы, сервера и фоновых служб нет |
| Доступ | страница открытая; данные доски доступны по персональному токену GitHub (права `repo`, `project`), который вводится в приложении и хранится только в браузере (`localStorage`, ключ `pb.token`); в репозитории и `~/.secrets/space.env` токена нет |
| Деплой | `git push origin main`: Pages публикует сам. Перед пушем `make test`; в GitHub Actions на каждый push и PR идёт `test` (`.github/workflows/test.yml`). При изменении файлов оболочки поднять версию кэша `CACHE = 'board-vN'` в `sw.js`, иначе клиенты останутся на старой |
| Статус | `gh run list -R Egorles/board-app --limit 5` (прогоны тестов), `gh api repos/Egorles/board-app/pages --jq .html_url` (Pages) |
| Логи | нет серверных; ошибки — в консоли браузера, прогоны — в GitHub Actions |
| Бэкап | данные задач живут в GitHub Projects (доска Personal), не в приложении; код — в git и на GitHub; локально в браузере только кэш и очередь неотправленных записей (`pb.cache`, `pb.queue`), копии нет |
| Откат | `git revert <коммит>` и `git push origin main`; поднять версию кэша в `sw.js` |
| Опасное | токен не коммитить и не выводить; не менять `sw.js` и `manifest.webmanifest` без проверки на телефоне: сломанный service worker кэшируется у клиентов |
