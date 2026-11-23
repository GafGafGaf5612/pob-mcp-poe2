# pob-mcp на Windows: как развернуть

Архив — это проект pob-mcp с этого Мака: MCP-сервер Path of Building, правила для агентов
(`AGENTS.md`, `CLAUDE.md`), готовые скрипты и все наши билды с отчётами. Секретов в архиве нет:
файл сессии трейда создаётся пустым, его заполняете вы.

## Что внутри

| Путь | Что это |
|---|---|
| `AGENTS.md`, `CLAUDE.md` | правила и накопленный опыт для Claude и других агентов — начните с них |
| `builds/2026-11-18_ultrabudget-mechanics/` | бюджетный Slayer: `golova-DSM-5div-L89.xml`, `REPORT.md`, все скрипты (правило 4–20, перебор, переспек, сборка из полос) |
| `builds/2026-11-18_golova-90m-dps/` | первая задача: 90 млн DPS (≈ 67 div), `REPORT.md` |
| `builds/2026-11-18_ninja-dsm-compare/` | сравнение с poe.ninja, `NOTES.md` |
| `setup-windows.ps1` | установщик для Windows |
| `run-pob-mcp.mjs` | запуск MCP-сервера (на Windows вместо `run-pob-mcp.sh`) |
| `smoke-test.mjs` | проверка всей цепочки: грузит итоговый билд Slayer и печатает его урон |
| `claude-memory/` | заметки памяти Claude с Мака. Необязательны: всё важное уже есть в `AGENTS.md` |

## 1. Поставить заранее

1. **Node.js LTS** (20 или новее): <https://nodejs.org>.
2. **Git for Windows**: <https://git-scm.com>. Он нужен и Claude Code.
3. **Claude Code** (CLI или вкладка Code в десктопном Claude).
4. **Path of Building Community** — обычный установщик с <https://pathofbuilding.community>.
   Запустите его один раз, чтобы появилась папка `Документы\Path of Building\Builds`.
5. **LuaJIT** — консольный `luajit.exe`, собранный не раньше июля 2026 года: старые версии не понимают
   `+=` в исходниках PoB. Если подходящего нет, установщик сам напечатает, как его собрать
   (около 5 минут, нужны Build Tools for Visual Studio). Положите его в `%LOCALAPPDATA%\LuaJIT\`,
   и установщик найдёт его сам.

## 2. Установка

1. Распакуйте архив, например в `C:\pob-mcp`. Лучше, чтобы в пути не было кириллицы и пробелов.
2. В PowerShell:

   ```powershell
   cd C:\pob-mcp
   powershell -ExecutionPolicy Bypass -File .\setup-windows.ps1
   ```

   Скрипт:
   - ставит зависимости (`npm ci`) и собирает сервер;
   - клонирует движок PoB (ветка `master`) в `%USERPROFILE%\PathOfBuilding`;
   - проверяет LuaJIT;
   - пишет `.mcp.json` и `.claude\settings.json` — запрет агентам править ваши билды;
   - создаёт пустой `.poe-session.env`;
   - создаёт ссылку `Документы\Path of Building\Builds\_agents` на папку `builds`;
   - в конце грузит итоговый билд Slayer и печатает его урон.

   Должно получиться около 20,5 млн. Если движок PoB новее, чем на Маке (2.68.1), цифра может немного отличаться.
3. Впишите сессию трейда в `.poe-session.env`, в строку `POE_SESSION_ID=...`. Значение берётся из cookie
   `POESESSID` на pathofexile.com: войдите на сайт, F12 → Application → Cookies. Этот файл никому
   не отдавайте. Агенты его не читают, а без сессии на трейде не ищут.
4. Откройте папку `C:\pob-mcp` в Claude Code и разрешите MCP-сервер `pob`.
5. Проверка в Claude Code: попросите, например, «загрузи
   `2026-11-18_ultrabudget-mechanics/golova-DSM-5div-L89.xml` и покажи DPS».

Готовые билды видны в PoB в разделе `_agents`.

## 3. Новые билды

Пишите задачу как обычно, например «вот мой билд X, бюджет 3 div, подними урон». Агент работает
по `AGENTS.md`:
- своя папка `builds\<дата>_<тема>`;
- ваш билд он только копирует и никогда не правит;
- честный конфиг, машинный перебор, правило 4–20 на трейде;
- отчёт `REPORT.md`.

Скрипты прошлых задач он копирует к себе из `builds\2026-11-18_ultrabudget-mechanics`.

## 4. Обновления

- pob-mcp: `git pull`, затем `npm ci` и `npm run build`. Это клон `ianderse/pob-mcp`, наши локальные файлы
  исключены из git.
- Движок PoB: `git pull` в `%USERPROFILE%\PathOfBuilding`. Обычный PoB обновляется сам.

## Если что-то не работает

| Симптом | Что делать |
|---|---|
| `'=' expected near '+'` | LuaJIT старый. Соберите новый по подсказке установщика и запустите скрипт снова |
| `module 'lua-utf8' not found` или ошибки DLL | `POB_PATH` в `.mcp.json` должен указывать на `...\PathOfBuilding\src`, рядом с которым лежит `runtime\`. LuaJIT должен быть 64-битным (x64 Native Tools) |
| `HeadlessWrapper.lua not found` | Клон PoB не скачался. Удалите `%USERPROFILE%\PathOfBuilding` и запустите скрипт снова |
| Скрипт не запускается | `powershell -ExecutionPolicy Bypass -File .\setup-windows.ps1` (политика выполнения) |
| Трейд не ищет | `.poe-session.env` пуст или сессия устарела (перелогиньтесь на сайте) |
| `smoke-test` упал | `node smoke-test.mjs` покажет ответ движка. С ним можно прийти к Claude |

Установщик написан и проверен по частям на Маке, а на Windows ещё не запускался. Если что-то упадёт,
покажите вывод Claude Code: правки, скорее всего, будут мелкие.
