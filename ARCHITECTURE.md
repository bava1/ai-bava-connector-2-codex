# Архитектура AI Bava Connector

## Согласованное решение

Вариант B предусматривает новую оболочку Electron + React и выборочный перенос backend-компонентов Coder 2 версии 0.4.7. Целевая платформа — Windows x64. Renderer использует TypeScript, React, MUI и Vite. Main работает на Node.js в Electron. Для упаковки предусмотрен Electron Builder. В исходном Coder интерфейс реализован на HTML, CSS и DOM-модулях TypeScript. В 0.1.0 реализованы [оболочка и сервис OpenRouter](src/connector/). Описание gateway относится к будущей серии.

В серии 0.1.x Test Chat передаёт запрос через типизированный Preload в Main. Main разрешает идентификатор модели через каталог и реестр, получает ключ соответствующего провайдера, запускает транспорт и возвращает события текста, завершения, ошибки и доступного usage. Отмена адресуется конкретному запросу. Состояние соединений и активных запросов принадлежит Main. Для серии 0.2.x к этому же пути добавится входящий HTTP-обработчик. Renderer отвечает за отображение и действия пользователя.

## Карта переноса из Coder 2

| Источник | Решение для Connector |
|---|---|
| [Provider Registry](src/backend/providers/registry/provider-registry-store.cts), [Model Catalog](src/backend/providers/catalog/provider-catalog-store.cts), [ModelSpec](src/shared/types/provider.cts) | Сохранить форматы записей и связь внутреннего ID модели с upstream-именем. Выделить выбор модели из настроек Coder. Удалить зависимость от workspace-подстановки. Эвристические признаки моделей требуют отдельного обозначения. |
| [Provider Key Store](src/backend/providers/keys/provider-key-store.cts) | Перенести хранение ключей по провайдерам через Electron safeStorage в собственный профиль Connector. |
| [Discovery и проверка соединения](src/backend/providers/catalog/provider-discovery.cts), [синхронизация](src/backend/app/ipc/handlers/provider-sync.cts) | Сохранить запрос каталога, проверку ключа там, где она реализована, отметку времени и отмену устаревшего обновления. Отвязать результат от окна и общего снимка Coder. |
| [OpenAiProvider](src/backend/providers/adapters/openai/openai-provider.cts), [SSE reader](src/backend/providers/adapters/openai/sse-reader.cts), [stream chunks](src/backend/providers/adapters/openai/stream-chunks.cts), [ошибки](src/backend/providers/contract/provider-errors.cts) | Сохранить исходящий fetch, инкрементальное чтение текста, разбор usage, отмену, тайм-ауты и обработку временных ошибок. В 0.1.x Test Chat вызывает этот транспорт напрямую. |
| [Контракт Tool Calling](src/backend/providers/contract/llm-provider.cts) | Для 0.2.x использовать сообщения с tool_calls и ролью tool. Сейчас генератор возвращает собранные вызовы в конце. Для внешнего SSE понадобятся дельты вызовов, идентификаторы и причина завершения; для обычного ответа — сборка JSON. Исполнение остаётся у клиента. |
| [Provider IPC](src/backend/app/ipc/handlers/provider-ipc.cts), [проверка IPC](src/backend/app/ipc/ipc-validation.cts), [контракты](src/shared/contracts/provider-api.cts) | Перенести узкие операции и проверки. Исключить общий DesktopState и остановку агентных запусков при смене ключа. |
| [Тесты провайдеров](test/ai-provider.test.cjs), [тесты NVIDIA](test/nvidia-provider.test.cjs), [Windows packaging](electron-builder.yml) | Переносить сценарии по мере подключения модулей. Использовать конфигурацию упаковки как образец с собственной идентичностью продукта, путями и ресурсами. |

[Создание сервисов Coder](src/backend/app/bootstrap/services.cts) связывает провайдер с AgentCore, CodingManager и ProjectChat. В Connector используется отдельный ConnectorService. AgentCore, CodingManager, Workspace Tools, исполнение системных команд, ProjectChat, Explorer, approvals, Undo/Diff и агентный цикл остаются в исходном продукте.

## Данные и будущий API

В Coder реестр и каталог хранятся в `providers.json` и `provider-models.json`; настройки приложения находятся в `desktop-state.json`. У Connector должны быть собственные appId и userData. Повторное использование форматов позволяет отдельно согласовать импорт данных. Совместное использование рабочего профиля Coder и перенос ключей по умолчанию не предусмотрены.

В 0.2.x сервер будет публиковать модели с однозначным ID и маршрутизировать запрос к выбранному провайдеру. Неизвестный ID должен приводить к ошибке. Для каждого внешнего запроса нужны собственные состояние и сигнал отмены, в том числе при отключении клиента. Управление сервером и журнал внешних подключений относятся к этой серии. Сегодня существующий транспорт читает ответы SSE от провайдеров; входящие маршруты Connector предстоит разработать.
