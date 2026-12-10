PORT ?= 8080

help: ## список команд
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | sed 's/:.*## /\t/'

install: ## поставить зависимости тестов
	npm install

dev: ## статический сервер на http://localhost:$(PORT)
	python3 -m http.server $(PORT)

test: ## браузерные тесты на моках
	npm test

status: ## последние прогоны тестов в GitHub Actions
	gh run list -R Egorles/board-app --limit 5

.PHONY: help install dev test status
