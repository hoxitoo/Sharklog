# SharkLog — ядро: карта файлов

Карта файлов `packages/core/src`: что где лежит и почему устроено так. Перенесена из корневого CLAUDE.md
2026-11-07, чтобы корневой файл (он грузится в каждую сессию и каждому агенту) не вёз её туда,
где работа идёт не в этой папке. **Правила проекта — в корневом `CLAUDE.md`, они действуют и здесь**;
этот файл их не заменяет и не дублирует.

## Структура core (packages/core/src/)

```
types/bet.ts          — Goal.reached (GoalReached: at — момент заморозки достигнутой цели, day — день достижения, её «сегодня»); Bet.settledAt — когда записан результат (не матч),
                        Bet.firstSettledAt — когда результат записан ВПЕРВЫЕ (исправление и «ожидание» его не двигают; учёт замороженной цели),
                        Bet.unsettledAt/resettledAt — последний отрезок «снова в игре» после результата (ставка вне учёта заморозки внутри него); BetStatus: 'pending'|'won'|'lost'|'refund'|'cashout'
                        BankrollTxType: 'deposit'|'withdrawal'|'adjustment' (у последнего amount ЗНАКОВЫЙ)
                        Bet: + tournament?: string, + closingOdds?: number (для CLV)
                        AppSettings: + generatedStrategy?: GeneratedStrategy, + roundAmounts: boolean, + disableChecklist?: boolean
                        GeneratedStrategy: + rationale?, keyPrinciples?, recommendedApproaches?,
                        recommendedBetTypes?, betTypeRationale?, oddsRationale? (6 rich output fields)
                        StrategyAnswers, + 10 union types
constants/index.ts    — SPORTS, BET_TYPES, STRATEGIES, FREE_LIMITS, ODDS_RANGES
utils/
  stats.ts            — calcDashboard, calcByField, calcByOddsRange, calcByDayOfWeek,
                        calcByHour, isInTilt, calcByTournament, calcByTeam, parseEventTeams, betPnl
                        betPnl(bet) — реализованный P&L одной ставки в копейках (общий хелпер)
                        expressLegs(bet) → StoredLeg[] — ноги экспресса (событие, исход, кэф ноги текстом) из «A vs B|1.85 /
                        C vs D|2.10» и «П1 / ТБ 2.5»; один разбор у карточки и у формы правки
                        side1x2(pick, team2) — сторона 1X2 сохранённого исхода для формы правки (обе формы)
                        getPickedTeams(event, pick) — внутренний хелпер: возвращает только команды,
                        на которые поставил игрок (П1/П2/Ф1/Ф2 и прямые имена); используется в calcByTeam
                        betBacksTeam(bet, team, { partial }) — тот же предикат наружу, для
                        фильтра списка ставок. partial ослабляет сравнение до подстроки — для
                        поля, в которое ПЕЧАТАЮТ, а не плитки, по которой тапнули («Ак» должно
                        находить «Ак Барс»). Точная форма остаётся дефолтом: именно она держит
                        длину отфильтрованного списка равной числу на плитке инсайтов
                        bankCash(txs) / currentBank(txs, bets) / pendingExposure(bets) — банк (см. соглашения)
  daily.ts            — calcDailyBreakdown/summarizeDays/toYmd — подневная статистика для дашборда
                        (cumPnl/balance всегда по всей истории; toYmd — локальная дата, не toISOString)
                        DayStats.adjustments — сверки отдельным бакетом, вне «внесено/выведено»
                        cashFlow(txs, cutoff) — внесено / выведено / разница (выведено − внесено) после дня cutoff; сверки — нет
                        normalizeTime(raw) — ведущее время ячейки CSV → HH:MM; parseClock(text) — строгое время из
                        поля формы (весь текст, часы ≤ 23, минуты ≤ 59, точка вместо двоеточия), иначе null
  betsCsv.ts          — buildBetsCSV / importBetsFromCSV / importBetsFromRows / parseAmount
                        один импорт-экспорт на оба приложения: BOM, CRLF, `,`/`;`/таб, алиасы колонок
  analytics.ts        — calcStreaks (лучшая W / худшая L / текущая), calcExtremes (макс выигрыш/проигрыш),
                        calcCLV (closingOdds),
                        calcTimeStats(bets, use12h) (6 4-часовых промежутков для доната + топ-4 часа с P&L),
                        calcMaxDrawdown (пик→дно кумулятивного P&L), calcEdge (WR vs безубыток),
                        RELIABLE_SAMPLE_MIN=100
                        calcPnlBuckets(bets, 'day'|'week'|'month', count) — чистый P&L по периодам
                        (группировка по bet.date, пустые бакеты сохраняются)
                        calcLuck(bets) — сигма-отклонение результата от безубытка (везение vs решения)
                        bankAtBetTime(bets, txs)(ставка | { date, id?, createdAt? } | день) — что было в учёте, когда
                        ставку вносили: всё, датированное не позже её дня, минус записанное после её
                        createdAt (результаты по settledAt, выводы и сверки по моменту ввода;
                        депозиты — всегда); внесённая после конца своего дня — начало дня, ничего не вычитая; новая
                        (без id и createdAt) — «сейчас»; голый день — начало дня. Все ставки разом — дерево Фенвика. Общий для плана, карточки, формы и Келли
                        stampSettlement(prev, next, now) (stats.ts) — settledAt в шаг с результатом, firstSettledAt — первый,
                        unsettledAt/resettledAt — отрезок в игре; оба стора;
                        legacySettledAt — запасной момент для старых данных (не позже конца дня ставки, не раньше её ввода)
                        betBankShare / calcBankShares — сколько % банка ставка принесла/забрала
                        calcPlanCompliance(bets, txs, limitPct) — доля ставок сверх лимита плана,
                        P&L в лимите / сверх него, топ отклонений
                        calcPlanAdherence(bets, txs, plan, { evaluate }) — счётчики «по плану»:
                        кэф в диапазоне, ставка в лимите (правило calcPlanCompliance), дни сверх
                        ставок в день; inPlanOdds(odds, plan, format) — тот же вопрос для формы
                        ставки; stakeOverPlan(stake, bank, pct) — ставка сверх доли, в копейках
                        calcBetYears(bets, now) — годы из данных + текущий, новые первыми
                        betsInYear(bets, year) — срез по календарному году
  kelly.ts            — kellyFraction, halfKelly, expectedValue, impliedProbability,
                        recommendedStake(bank, odds, p, maxFraction = 0.05, multiplier = 0.5),
                        stepProbability(p, ±1) — шаг «моей оценки» ±5 п.п. в 5–95%
  oddsFormat.ts       — parseOdds / formatOddsAs / rangeFormat / ODDS_FORMATS: шесть форматов кэфов ↔ десятичный
  currency.ts         — CURRENCIES (знаки), currencySymbol, currencyFromUnit, suggestCurrency, BANKROLL_TIERS
  formatters.ts       — formatMoney(kopecks, currency='₽', maxDecimals=2), parseMoneyInput, formatOdds, formatPercent (adds + prefix)
  goals.ts            — calcGoalProgress(goal, bets, txs, now): прогресс, срок, темп, прогноз, ROI, ряд для
                        графика; achieved — день на цели был ИЛИ сумма на цели сейчас (остаётся достигнутой), не до
                        даты начала; reachedOn (первый ДЕНЬ ряда на цели), reachedInDays, pnlPerDayToReach (только ставки);
                        goalsFor(цели, isPro, лимит, достигнута) → open/locked/taken — достигнутые слот не занимают;
                        goalBoard(…) — сводка экранов целей (главная, открытые, full); goalFitsPlan(цель как сохраняемая, …)
                        — проверка Free при сохранении; activeGoals / mainGoal(цели, достигнута);
                        freezeReachedGoals(цели, ставки, переводы) — заморозить достигнутые и снять заморозку, которую учёт
                        её момента больше не держит (null — нечего); у цели с `reached` calcGoalProgress считает по учёту,
                        записанному к `reached.at` (bookAsOf: ставки по firstSettledAt ?? settledAt ?? legacySettledAt — с результатом
                        сейчас, переводы по моменту ввода; кэш на массивы, тот же учёт старого момента — тем же объектом, числа — на учёт и цель),
                        «сегодня» — reached.day (часы и пояс не двигают), срок — от сегодня; заморозка, которую учёт её момента не держит,
                        ХРАНИТСЯ (цель живая, отмена ошибки её возвращает), заменяется только новым достижением; freezeMoment — «сейчас»
                        (+10 мин), запись далеко впереди — только если цель достигла она; reachedValue — сумма дня достижения;
                        keepReached(было, стало) — правка: вид и начало снимают; recordedAt(ставки, цели, момент) — бэкап «Добавить к
                        текущим» как записанный сейчас: моменты ставок и заморозок его целей — к моменту добавления в своём порядке
                        addDays / daysBetween (календарные дни, без DST)
  teams.ts            — upsertTeams(список, имена, спорт, дисциплина, newId) / cleanTeamNames — список команд обоих сторов
                        teamsFromBets(bets) → TeamSuggestion[] — подсказки команд из самих ставок (спорт и дисциплина —
                        как у ставок сейчас; у экспресса спорт — только у первой ноги, команды остальных — без спорта,
                        если имя не известно со спортом), кэш на массив; sportOfTeam(team) — что ставит форма при выборе
                        команды (null для «Другое» и команды без спорта); choiceAfterPick / choiceAfterClear — что выбор
                        и очистка команды делают со спортом формы (не поверх выбора пользователя и другого поля)
  heatmap.ts          — calcHeatmap(bets, weeks, now) (дни × 7, P&L через betPnl) / heatLevel(день) −3…3 или null
  strategyBuilder.ts  — STRATEGY_QUESTIONS (10 вопросов), buildStrategy(answers),
                        STRATEGY_ODDS_BANDS — диапазоны кэфов и для вопроса, и для плана;
                        strategyPlan(strategy) — числа сохранённого плана (кэфы — из ответов);
                        activeStrategy(settings) — действующая стратегия (выключенная — undefined);
                        strategySince(strategy) — первый день, который план судит (собран или включён заново)
                        strategyTextIds(answers) — КАКИЕ тексты положены профилю (id имени, предложений
                        обоснования, 4 принципов, диапазона, совета по типу ставок); ru/en-таблицы
                        для запекания — RU/EN там же
  migrations.ts       — migrate(raw); v3 округляет кэфы экспрессов до 2 знаков, v4 дополняет время «H:MM» до «HH:MM».
                        JSON-восстановление тоже гонится через migrate(), иначе старый бэкап
                        возвращает уже исправленные баги
```
