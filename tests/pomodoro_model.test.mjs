import test from "node:test"
import assert from "node:assert/strict"
import { createRequire } from "node:module"

const require = createRequire(import.meta.url)
const Model = require("../PomodoroModel.js")

const MIN = 60 * 1000
const DAY = 24 * 60 * MIN

function localMs(year, month, day, hour = 9, minute = 0, second = 0) {
  return new Date(year, month - 1, day, hour, minute, second, 0).getTime()
}

test("initial state starts idle in focus phase with default 25 minutes", () => {
  const settings = Model.normalizeSettings({})
  const state = Model.createInitialState(settings)

  assert.equal(state.phase, "focus")
  assert.equal(state.status, "idle")
  assert.equal(state.durationMs, 25 * MIN)
  assert.equal(state.remainingMs, 25 * MIN)
  assert.equal(state.endAtMs, null)
  assert.equal(state.completedInCycle, 0)
  assert.equal(state.goal, "")
  assert.equal(state.goalLocked, false)
  assert.equal(Model.formatTime(state.remainingMs), "25:00")
  assert.equal(Model.progress(state), 0)
})

test("start, tick, pause, resume, and reset follow wall-clock timestamps", () => {
  const settings = Model.normalizeSettings({ focusMinutes: 25 })
  const history = Model.createInitialHistory()
  const t0 = localMs(2026, 12, 4, 10, 0, 0)

  let state = Model.createInitialState(settings)
  state = Model.start(state, settings, t0)
  assert.equal(state.status, "running")
  assert.equal(state.endAtMs, t0 + 25 * MIN)

  // Tick 10 seconds later
  const ticked = Model.tick(state, history, settings, t0 + 10_000)
  assert.equal(ticked.event, null)
  assert.equal(ticked.state.remainingMs, 25 * MIN - 10_000)
  assert.equal(Model.formatTime(ticked.state.remainingMs), "24:50")

  // Pause 1 minute later
  const paused = Model.pause(ticked.state, t0 + 60_000)
  assert.equal(paused.status, "paused")
  assert.equal(paused.endAtMs, null)
  assert.equal(paused.remainingMs, 24 * MIN)

  // Resume 5 minutes later — wall clock advances without losing paused remaining time
  const resumed = Model.start(paused, settings, t0 + 6 * MIN)
  assert.equal(resumed.status, "running")
  assert.equal(resumed.endAtMs, t0 + 30 * MIN)

  // Reset returns to idle with full duration of current phase
  const resetState = Model.reset(resumed, settings)
  assert.equal(resetState.status, "idle")
  assert.equal(resetState.phase, "focus")
  assert.equal(resetState.remainingMs, 25 * MIN)
  assert.equal(resetState.endAtMs, null)
})

test("completing a focus session records history, clears and unlocks goal, and waits in manual confirm mode", () => {
  const settings = Model.normalizeSettings({
    focusMinutes: 25,
    shortBreakMinutes: 5,
    roundsBeforeLongBreak: 4,
    autoStartBreak: false
  })
  const t0 = localMs(2026, 12, 4, 14, 0, 0)

  let state = Model.createInitialState(settings)
  state = Model.confirmGoal(state, "  写番茄钟状态机\n第二行 ")
  assert.equal(state.goal, "写番茄钟状态机 第二行")
  assert.equal(state.goalLocked, true)

  state = Model.start(state, settings, t0)
  const done = Model.tick(state, Model.createInitialHistory(), settings, t0 + 25 * MIN)

  assert.equal(done.event.type, "completed")
  assert.equal(done.event.completedPhase, "focus")
  assert.equal(done.event.nextPhase, "short_break")
  assert.equal(done.event.autoStarted, false)

  assert.equal(done.state.phase, "short_break")
  assert.equal(done.state.status, "idle")
  assert.equal(done.state.remainingMs, 5 * MIN)
  assert.equal(done.state.completedInCycle, 1)
  assert.equal(done.state.goal, "")
  assert.equal(done.state.goalLocked, false)

  const today = Model.todaySummary(done.history, t0 + 25 * MIN)
  assert.equal(today.count, 1)
  assert.equal(today.minutes, 25)
  assert.equal(today.records[0].goal, "写番茄钟状态机 第二行")
  assert.match(done.event.notificationTitle, /今日第 1 个番茄/)
  assert.match(done.event.notificationBody, /写番茄钟状态机 第二行/)
})

test("confirmGoal locks non-empty goal immutably until focus ends, is skipped, or is reset", () => {
  const settings = Model.normalizeSettings({ focusMinutes: 25 })
  const t0 = localMs(2026, 12, 4, 15, 0, 0)

  // Blank confirmation does not lock
  let state = Model.createInitialState(settings)
  state = Model.confirmGoal(state, "   \n\t ")
  assert.equal(state.goal, "")
  assert.equal(state.goalLocked, false)

  // Confirming non-empty goal locks it and blocks further edits
  state = Model.confirmGoal(state, "  刷视频  ")
  assert.equal(state.goal, "刷视频")
  assert.equal(state.goalLocked, true)

  const afterSet = Model.setGoal(state, "改成别的")
  assert.equal(afterSet.goal, "刷视频")
  assert.equal(afterSet.goalLocked, true)

  const afterClear = Model.setGoal(state, "")
  assert.equal(afterClear.goal, "刷视频")
  assert.equal(afterClear.goalLocked, true)

  const afterReconfirm = Model.confirmGoal(state, "再次修改")
  assert.equal(afterReconfirm.goal, "刷视频")
  assert.equal(afterReconfirm.goalLocked, true)

  // Persists across serialize / deserialize and appears in statusSnapshot
  const running = Model.start(state, settings, t0)
  const restored = Model.deserializeState(Model.serializeState(running), settings, t0 + 5 * MIN)
  assert.equal(restored.goal, "刷视频")
  assert.equal(restored.goalLocked, true)
  assert.equal(Model.statusSnapshot(restored, Model.createInitialHistory(), settings, t0 + 5 * MIN).goalLocked, true)

  // Corrupted empty goal with goalLocked=true deserializes unlocked
  const malformed = Model.deserializeState(JSON.stringify({ phase: "focus", status: "idle", goal: "", goalLocked: true }), settings, t0)
  assert.equal(malformed.goal, "")
  assert.equal(malformed.goalLocked, false)

  // Reset clears and unlocks
  const afterReset = Model.reset(running, settings)
  assert.equal(afterReset.goal, "")
  assert.equal(afterReset.goalLocked, false)

  // Skip during focus (< 1 min elapsed) clears and unlocks without recording
  const afterSkipRes = Model.skip(running, Model.createInitialHistory(), settings, t0)
  assert.equal(afterSkipRes.event, null)
  assert.equal(afterSkipRes.state.phase, "short_break")
  assert.equal(afterSkipRes.state.goal, "")
  assert.equal(afterSkipRes.state.goalLocked, false)

  // Manual phase switching is disabled
  assert.equal(Model.selectPhase, undefined)
})

test("replaceGoal updates, unlocks/clears, and sanitizes an already locked goal", () => {
  const settings = Model.normalizeSettings({ focusMinutes: 25 })
  let state = Model.confirmGoal(Model.createInitialState(settings), "原始目标")
  assert.equal(state.goal, "原始目标")
  assert.equal(state.goalLocked, true)

  // Updating a locked goal sanitizes newlines/control chars and keeps it locked
  state = Model.replaceGoal(state, "  更新后\n目标\x07  ")
  assert.equal(state.goal, "更新后 目标")
  assert.equal(state.goalLocked, true)

  // Replacing with blank text clears and unlocks
  state = Model.replaceGoal(state, "   \t\n ")
  assert.equal(state.goal, "")
  assert.equal(state.goalLocked, false)

  // Replacing from unlocked state with non-empty text locks it
  state = Model.replaceGoal(state, "新专注")
  assert.equal(state.goal, "新专注")
  assert.equal(state.goalLocked, true)
})

test("4th completed focus triggers long break, and finishing long break resets cycle counter", () => {
  const settings = Model.normalizeSettings({
    focusMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 15,
    roundsBeforeLongBreak: 4
  })
  let state = Model.createInitialState(settings)
  let history = Model.createInitialHistory()
  let now = localMs(2026, 12, 4, 9, 0, 0)

  for (let i = 1; i <= 3; i++) {
    state = Model.start(state, settings, now)
    now += 25 * MIN
    const focusDone = Model.tick(state, history, settings, now)
    state = focusDone.state
    history = focusDone.history
    assert.equal(state.phase, "short_break")
    assert.equal(state.completedInCycle, i)

    state = Model.start(state, settings, now)
    now += 5 * MIN
    const breakDone = Model.tick(state, history, settings, now)
    state = breakDone.state
    history = breakDone.history
    assert.equal(state.phase, "focus")
  }

  // 4th focus round -> long_break
  state = Model.start(state, settings, now)
  now += 25 * MIN
  const fourthDone = Model.tick(state, history, settings, now)
  assert.equal(fourthDone.state.phase, "long_break")
  assert.equal(fourthDone.state.durationMs, 15 * MIN)
  assert.equal(fourthDone.state.completedInCycle, 4)

  // Finishing long_break -> focus with cycle reset to 0
  let afterLong = Model.start(fourthDone.state, settings, now)
  now += 15 * MIN
  const longDone = Model.tick(afterLong, fourthDone.history, settings, now)
  assert.equal(longDone.state.phase, "focus")
  assert.equal(longDone.state.completedInCycle, 0)
  assert.equal(Model.todaySummary(longDone.history, now).count, 4)
  assert.equal(Model.todaySummary(longDone.history, now).minutes, 100)
})

test("autoStartBreak and autoStartFocus independently auto-start the next phase without fabricating missed rounds", () => {
  const settings = Model.normalizeSettings({
    focusMinutes: 25,
    shortBreakMinutes: 5,
    autoStartBreak: true,
    autoStartFocus: true
  })
  const t0 = localMs(2026, 12, 4, 10, 0, 0)

  let state = Model.start(Model.createInitialState(settings), settings, t0)
  // Simulate laptop sleep for 2 hours past endAtMs
  const wakeAt = t0 + 120 * MIN
  const done = Model.tick(state, Model.createInitialHistory(), settings, wakeAt)

  assert.equal(done.state.phase, "short_break")
  assert.equal(done.state.status, "running")
  // Auto-started from wake time cleanly — only 1 completion recorded, not fabricated rounds
  assert.equal(done.state.endAtMs, wakeAt + 5 * MIN)
  assert.equal(done.history.records.length, 1)

  // Completing short break auto-starts focus
  const focusStart = Model.tick(done.state, done.history, settings, wakeAt + 5 * MIN)
  assert.equal(focusStart.state.phase, "focus")
  assert.equal(focusStart.state.status, "running")
  assert.equal(focusStart.state.endAtMs, wakeAt + 30 * MIN)
})

test("skipping idle or under-1-minute focus does NOT count as a completed pomodoro", () => {
  const settings = Model.normalizeSettings({})
  const history = Model.createInitialHistory()
  const t0 = localMs(2026, 12, 4, 11, 0, 0)

  // Idle focus skip
  const idleSkip = Model.skip(Model.createInitialState(settings), history, settings, t0)
  assert.equal(idleSkip.event, null)
  assert.equal(idleSkip.state.phase, "short_break")
  assert.equal(idleSkip.state.status, "idle")
  assert.equal(idleSkip.state.completedInCycle, 0)
  assert.equal(idleSkip.history.records.length, 0)

  // Running focus < 60s (59.999s) -> pure skip, clears goal, no record
  let state = Model.confirmGoal(Model.createInitialState(settings), "误触测试")
  state = Model.start(state, settings, t0)
  const shortRunSkip = Model.skip(state, history, settings, t0 + 59_999)
  assert.equal(shortRunSkip.event, null)
  assert.equal(shortRunSkip.state.phase, "short_break")
  assert.equal(shortRunSkip.state.status, "idle")
  assert.equal(shortRunSkip.state.completedInCycle, 0)
  assert.equal(shortRunSkip.state.goal, "")
  assert.equal(shortRunSkip.state.goalLocked, false)
  assert.equal(shortRunSkip.history.records.length, 0)

  // Paused focus < 60s even after waiting 10 minutes while paused -> pure skip
  const pausedShort = Model.pause(state, t0 + 30_000)
  const shortPauseSkip = Model.skip(pausedShort, history, settings, t0 + 10 * MIN)
  assert.equal(shortPauseSkip.event, null)
  assert.equal(shortPauseSkip.state.phase, "short_break")
  assert.equal(shortPauseSkip.state.completedInCycle, 0)
  assert.equal(shortPauseSkip.history.records.length, 0)

  // Skipping break returns to focus in idle without event or history
  const backToFocus = Model.skip(shortRunSkip.state, shortRunSkip.history, settings, t0 + 60_000)
  assert.equal(backToFocus.event, null)
  assert.equal(backToFocus.state.phase, "focus")
  assert.equal(backToFocus.state.status, "idle")
  assert.equal(backToFocus.history.records.length, 0)
})

test("early-completing focus at >= 1 minute counts as a pomodoro, rounds elapsed minutes, advances cycle, and respects pause time", () => {
  const settings = Model.normalizeSettings({
    focusMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 15,
    roundsBeforeLongBreak: 4,
    autoStartBreak: false
  })
  const t0 = localMs(2026, 12, 4, 14, 0, 0)

  // 1. Exact 60s threshold -> 1 min recorded
  let s1 = Model.confirmGoal(Model.createInitialState(settings), "快速收尾")
  s1 = Model.start(s1, settings, t0)
  const done1 = Model.skip(s1, Model.createInitialHistory(), settings, t0 + 60_000)
  assert.equal(done1.event.type, "completed")
  assert.equal(done1.event.completedPhase, "focus")
  assert.equal(done1.event.nextPhase, "short_break")
  assert.equal(done1.event.autoStarted, false)
  assert.match(done1.event.notificationTitle, /今日第 1 个番茄/)
  assert.match(done1.event.notificationBody, /目标：快速收尾/)
  assert.equal(done1.state.phase, "short_break")
  assert.equal(done1.state.status, "idle")
  assert.equal(done1.state.completedInCycle, 1)
  assert.equal(done1.state.goal, "")
  assert.equal(done1.state.goalLocked, false)
  assert.equal(Model.todaySummary(done1.history, t0 + 60_000).count, 1)
  assert.equal(Model.todaySummary(done1.history, t0 + 60_000).minutes, 1)
  assert.equal(done1.history.records[0].goal, "快速收尾")

  // 2. Rounding boundaries: 14m20s -> 14m, 14m40s -> 15m, 1m30s -> 2m, 24m50s -> 25m
  const roundCases = [
    [14 * MIN + 20_000, 14],
    [14 * MIN + 40_000, 15],
    [1 * MIN + 30_000, 2],
    [24 * MIN + 50_000, 25]
  ]
  for (const [elapsedMs, expectedMins] of roundCases) {
    const running = Model.start(Model.createInitialState(settings), settings, t0)
    const res = Model.skip(running, Model.createInitialHistory(), settings, t0 + elapsedMs)
    assert.equal(res.history.records.length, 1)
    assert.equal(res.history.records[0].minutes, expectedMins)
  }

  // 3. Paused time is excluded when running after pause: focus 10m, pause 30m, resume 4m40s -> 15m (NOT 45m)
  let s3 = Model.start(Model.createInitialState(settings), settings, t0)
  s3 = Model.pause(s3, t0 + 10 * MIN)
  s3 = Model.start(s3, settings, t0 + 40 * MIN)
  const done3 = Model.skip(s3, Model.createInitialHistory(), settings, t0 + 44 * MIN + 40_000)
  assert.equal(done3.history.records[0].minutes, 15)

  // 4. Early-completing while paused uses remainingMs and sets completedAtMs to now
  let s4 = Model.start(Model.createInitialState(settings), settings, t0)
  s4 = Model.pause(s4, t0 + 12 * MIN + 35_000)
  const skipAt = t0 + 32 * MIN
  const done4 = Model.skip(s4, Model.createInitialHistory(), settings, skipAt)
  assert.equal(done4.history.records[0].minutes, 13)
  assert.equal(done4.history.records[0].completedAtMs, skipAt)

  // 5. 4th early completion triggers long_break and respects autoStartBreak: true
  const autoSettings = Model.normalizeSettings({
    focusMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 15,
    roundsBeforeLongBreak: 4,
    autoStartBreak: true
  })
  let s5 = Model.createInitialState(autoSettings)
  s5.completedInCycle = 3
  s5 = Model.start(s5, autoSettings, t0)
  const done5 = Model.skip(s5, Model.createInitialHistory(), autoSettings, t0 + 10 * MIN)
  assert.equal(done5.state.phase, "long_break")
  assert.equal(done5.state.status, "running")
  assert.equal(done5.state.completedInCycle, 4)
  assert.equal(done5.state.endAtMs, t0 + 10 * MIN + 15 * MIN)
  assert.equal(done5.event.autoStarted, true)

  // 6. Reset after 15m of focus still discards without recording
  const ran15 = Model.pause(Model.start(Model.createInitialState(settings), settings, t0), t0 + 15 * MIN)
  const resetRes = Model.reset(ran15, settings)
  assert.equal(resetRes.completedInCycle, 0)
  assert.equal(resetRes.status, "idle")
})

test("changing duration affects idle immediately, but leaves running or paused sessions untouched", () => {
  const s25 = Model.normalizeSettings({ focusMinutes: 25 })
  const s45 = Model.normalizeSettings({ focusMinutes: 45 })
  const t0 = localMs(2026, 12, 4, 15, 0, 0)

  // Idle updates immediately
  const idle = Model.createInitialState(s25)
  const idleUpdated = Model.applySettings(idle, s45)
  assert.equal(idleUpdated.durationMs, 45 * MIN)
  assert.equal(idleUpdated.remainingMs, 45 * MIN)

  // Running stays at original 25m
  const running = Model.start(idle, s25, t0)
  const runningUpdated = Model.applySettings(running, s45)
  assert.equal(runningUpdated.durationMs, 25 * MIN)
  assert.equal(runningUpdated.endAtMs, t0 + 25 * MIN)

  // Paused stays at remaining time
  const paused = Model.pause(running, t0 + 5 * MIN)
  const pausedUpdated = Model.applySettings(paused, s45)
  assert.equal(pausedUpdated.durationMs, 25 * MIN)
  assert.equal(pausedUpdated.remainingMs, 20 * MIN)
})

test("state serialization preserves running timer across shell reload", () => {
  const settings = Model.normalizeSettings({ focusMinutes: 25 })
  const t0 = localMs(2026, 12, 4, 16, 0, 0)

  let state = Model.setGoal(Model.createInitialState(settings), "重构面板")
  state = Model.start(state, settings, t0)

  const raw = Model.serializeState(state)
  const restored = Model.deserializeState(raw, settings, t0 + 10 * MIN)

  assert.equal(restored.status, "running")
  assert.equal(restored.endAtMs, t0 + 25 * MIN)
  assert.equal(restored.remainingMs, 15 * MIN)
  assert.equal(restored.goal, "重构面板")
})

test("history enforces natural midnight boundary, 7-day summary, and 30-day retention", () => {
  const now = localMs(2026, 12, 4, 20, 0, 0)
  const rawHistory = JSON.stringify({
    version: 1,
    records: [
      // 35 days ago -> should be pruned
      { id: "old", dateKey: Model.dateKeyFor(now - 35 * DAY), completedAtMs: now - 35 * DAY, minutes: 25, goal: "旧记录" },
      // Yesterday 23:50
      { id: "yest", dateKey: Model.dateKeyFor(now - DAY), completedAtMs: localMs(2026, 12, 3, 23, 50), minutes: 25, goal: "昨晚" },
      // Today 00:05
      { id: "t1", dateKey: Model.dateKeyFor(now), completedAtMs: localMs(2026, 12, 4, 0, 5), minutes: 25, goal: "凌晨" },
      // Today 18:30
      { id: "t2", dateKey: Model.dateKeyFor(now), completedAtMs: localMs(2026, 12, 4, 18, 30), minutes: 30, goal: "傍晚" }
    ]
  })

  const history = Model.deserializeHistory(rawHistory, now)
  assert.equal(history.records.length, 3)

  const today = Model.todaySummary(history, now)
  assert.equal(today.count, 2)
  assert.equal(today.minutes, 55)
  // Newest first
  assert.equal(today.records[0].id, "t2")
  assert.equal(today.records[1].id, "t1")

  const recent7 = Model.recentDaysSummary(history, now, 7)
  assert.equal(recent7.length, 7)
  assert.equal(recent7[0].isToday, true)
  assert.equal(recent7[0].label, "今天")
  assert.equal(recent7[0].count, 2)
  assert.equal(recent7[1].label, "昨天")
  assert.equal(recent7[1].count, 1)
})

test("markup-shaped goal text is neutralized for notification sinks", () => {
  const settings = Model.normalizeSettings({ focusMinutes: 25 })
  const t0 = localMs(2026, 12, 4, 12, 0)
  let state = Model.createInitialState(settings)
  state = Model.setGoal(state, '<img src="https://example.invalid/x"> 专注 & 测试')
  state = Model.start(state, settings, t0)
  const done = Model.tick(state, Model.createInitialHistory(), settings, t0 + 25 * MIN)
  assert.ok(!done.event.notificationBody.includes("<img"))
  assert.ok(done.event.notificationBody.includes("&lt;img"))
  assert.ok(done.event.notificationBody.includes("&amp;"))
})

test("soundCommandArgs validates custom sound path and respects soundEnabled", () => {
  const muted = Model.normalizeSettings({ soundEnabled: false })
  assert.equal(Model.soundCommandArgs(muted), null)

  const defaultSound = Model.normalizeSettings({ soundEnabled: true, customSoundPath: "" })
  assert.deepEqual(Model.soundCommandArgs(defaultSound), ["pw-play", Model.DEFAULT_SOUND_PATH])

  const custom = Model.normalizeSettings({ soundEnabled: true, customSoundPath: "/home/ziqi/bell.ogg" })
  assert.deepEqual(Model.soundCommandArgs(custom), ["pw-play", "/home/ziqi/bell.ogg"])

  // Unsafe control chars/newlines fall back to default path
  const bad = Model.normalizeSettings({ soundEnabled: true, customSoundPath: "/tmp/a\nrm -rf /" })
  assert.deepEqual(Model.soundCommandArgs(bad), ["pw-play", Model.DEFAULT_SOUND_PATH])
})

test("localized phase labels, status labels, and warm break notifications use 小憩 and 休整", () => {
  assert.equal(Model.phaseLabel("focus"), "专注")
  assert.equal(Model.phaseLabel("short_break"), "小憩")
  assert.equal(Model.phaseLabel("long_break"), "休整")

  assert.equal(Model.statusLabel({ phase: "short_break", status: "idle" }), "准备小憩")
  assert.equal(Model.statusLabel({ phase: "short_break", status: "running" }), "小憩中")
  assert.equal(Model.statusLabel({ phase: "short_break", status: "paused" }), "小憩已暂停")
  assert.equal(Model.statusLabel({ phase: "long_break", status: "idle" }), "准备休整")
  assert.equal(Model.statusLabel({ phase: "long_break", status: "running" }), "休整中")
  assert.equal(Model.statusLabel({ phase: "long_break", status: "paused" }), "休整已暂停")

  const t0 = localMs(2026, 12, 5, 10, 0, 0)
  const manualSettings = Model.normalizeSettings({
    focusMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 15,
    roundsBeforeLongBreak: 2,
    autoStartBreak: false,
    autoStartFocus: false
  })

  // Manual: focus -> short_break -> focus -> long_break -> focus
  let state = Model.start(Model.createInitialState(manualSettings), manualSettings, t0)
  let hist = Model.createInitialHistory()

  const toShort = Model.tick(state, hist, manualSettings, t0 + 25 * MIN)
  assert.equal(toShort.event.notificationBody, "小憩片刻（5 分钟）")

  const shortDone = Model.tick(Model.start(toShort.state, manualSettings, t0 + 25 * MIN), toShort.history, manualSettings, t0 + 30 * MIN)
  assert.equal(shortDone.event.notificationTitle, "小憩结束")
  assert.equal(shortDone.event.notificationBody, "歇好了，准备下一轮专注（25 分钟）")

  const toLong = Model.tick(Model.start(shortDone.state, manualSettings, t0 + 30 * MIN), shortDone.history, manualSettings, t0 + 55 * MIN)
  assert.equal(toLong.event.notificationBody, "好好休整一下（15 分钟）")

  const longDone = Model.tick(Model.start(toLong.state, manualSettings, t0 + 55 * MIN), toLong.history, manualSettings, t0 + 70 * MIN)
  assert.equal(longDone.event.notificationTitle, "休整结束")
  assert.equal(longDone.event.notificationBody, "歇好了，准备下一轮专注（25 分钟）")

  // Auto-start notifications
  const autoSettings = Model.normalizeSettings({
    focusMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 15,
    roundsBeforeLongBreak: 2,
    autoStartBreak: true,
    autoStartFocus: true
  })

  const autoShort = Model.tick(Model.start(Model.createInitialState(autoSettings), autoSettings, t0), Model.createInitialHistory(), autoSettings, t0 + 25 * MIN)
  assert.equal(autoShort.event.notificationBody, "已自动开始小憩，放松片刻（5 分钟）")

  const autoFocus = Model.tick(autoShort.state, autoShort.history, autoSettings, t0 + 30 * MIN)
  assert.equal(autoFocus.event.notificationTitle, "小憩结束")
  assert.equal(autoFocus.event.notificationBody, "已自动开启下一轮专注（25 分钟）")

  const autoLong = Model.tick(autoFocus.state, autoFocus.history, autoSettings, t0 + 55 * MIN)
  assert.equal(autoLong.event.notificationBody, "已自动开始休整，充分回血（15 分钟）")
})

test("parseThemePhaseColors extracts theme green/magenta with color2/color5 and default fallbacks", () => {
  const fullToml = [
    'mode = "dark"',
    'accent = "#7aa2f7"',
    'green = "#9ece6a" # inline comment',
    "magenta = '#ad8ee6'",
    'color2 = "#112233"',
    'color5 = "#445566"'
  ].join("\n")
  assert.deepEqual(Model.parseThemePhaseColors(fullToml), {
    shortBreak: "#9ece6a",
    longBreak: "#ad8ee6"
  })

  const bareHexWithBase16Fallback = [
    "color2 = #00aa55",
    "color5 = #bb44dd"
  ].join("\n")
  assert.deepEqual(Model.parseThemePhaseColors(bareHexWithBase16Fallback), {
    shortBreak: "#00aa55",
    longBreak: "#bb44dd"
  })

  const malformed = [
    'green = "not-a-color"',
    'magenta = #12345',
    'color2 = "#abcdef12"'
  ].join("\n")
  assert.deepEqual(Model.parseThemePhaseColors(malformed), Model.DEFAULT_THEME_COLORS)
  assert.deepEqual(Model.parseThemePhaseColors(""), Model.DEFAULT_THEME_COLORS)
})
