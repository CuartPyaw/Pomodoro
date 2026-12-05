var MIN_MS = 60 * 1000
var DAY_MS = 24 * 60 * MIN_MS

var DEFAULT_SOUND_PATH = "/usr/share/sounds/freedesktop/stereo/complete.oga"
var MAX_GOAL_LENGTH = 80
var MAX_SOUND_PATH_LENGTH = 512
var RETENTION_DAYS = 30
var MAX_RECORDS_PER_DAY = 200

var DEFAULT_SETTINGS = {
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  roundsBeforeLongBreak: 4,
  autoStartBreak: false,
  autoStartFocus: false,
  soundEnabled: true,
  customSoundPath: ""
}

function clampInt(value, min, max, fallback) {
  var n = Number(value)
  if (!isFinite(n)) return fallback
  n = Math.round(n)
  if (n < min) return min
  if (n > max) return max
  return n
}

function sanitizeGoal(raw) {
  var text = String(raw === undefined || raw === null ? "" : raw)
  text = text.replace(/[\r\n\t]+/g, " ")
  text = text.replace(/[\u0000-\u001f\u007f]/g, "")
  text = text.replace(/\s+/g, " ").trim()
  if (text.length > MAX_GOAL_LENGTH) text = text.slice(0, MAX_GOAL_LENGTH)
  return text
}

function sanitizeSoundPath(raw) {
  var text = String(raw === undefined || raw === null ? "" : raw).trim()
  if (!text || text.length > MAX_SOUND_PATH_LENGTH) return ""
  if (/[\u0000-\u001f\u007f]/.test(text)) return ""
  return text
}

function escapeMarkup(raw) {
  return String(raw === undefined || raw === null ? "" : raw)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
}

function normalizeSettings(raw) {
  var src = raw && typeof raw === "object" ? raw : {}
  return {
    focusMinutes: clampInt(src.focusMinutes, 1, 180, DEFAULT_SETTINGS.focusMinutes),
    shortBreakMinutes: clampInt(src.shortBreakMinutes, 1, 60, DEFAULT_SETTINGS.shortBreakMinutes),
    longBreakMinutes: clampInt(src.longBreakMinutes, 1, 90, DEFAULT_SETTINGS.longBreakMinutes),
    roundsBeforeLongBreak: clampInt(src.roundsBeforeLongBreak, 2, 12, DEFAULT_SETTINGS.roundsBeforeLongBreak),
    autoStartBreak: src.autoStartBreak === true,
    autoStartFocus: src.autoStartFocus === true,
    soundEnabled: src.soundEnabled === undefined ? DEFAULT_SETTINGS.soundEnabled : src.soundEnabled !== false,
    customSoundPath: sanitizeSoundPath(src.customSoundPath)
  }
}

function validPhase(phase) {
  return phase === "focus" || phase === "short_break" || phase === "long_break"
}

function phaseDurationMs(phase, settings) {
  var s = normalizeSettings(settings)
  if (phase === "short_break") return s.shortBreakMinutes * MIN_MS
  if (phase === "long_break") return s.longBreakMinutes * MIN_MS
  return s.focusMinutes * MIN_MS
}

function createInitialState(settings) {
  var s = normalizeSettings(settings)
  var dur = phaseDurationMs("focus", s)
  return {
    phase: "focus",
    status: "idle",
    durationMs: dur,
    remainingMs: dur,
    endAtMs: null,
    completedInCycle: 0,
    goal: "",
    goalLocked: false
  }
}

function createInitialHistory() {
  return {
    version: 1,
    records: []
  }
}

function pad2(n) {
  return n < 10 ? "0" + n : String(n)
}

function dateKeyFor(nowMs) {
  var d = new Date(typeof nowMs === "number" && isFinite(nowMs) ? nowMs : Date.now())
  return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate())
}

function formatClockTime(tsMs) {
  var d = new Date(tsMs)
  return pad2(d.getHours()) + ":" + pad2(d.getMinutes())
}

function formatTime(remainingMs) {
  var ms = typeof remainingMs === "number" && isFinite(remainingMs) ? Math.max(0, remainingMs) : 0
  var totalSeconds = Math.ceil(ms / 1000)
  var minutes = Math.floor(totalSeconds / 60)
  var seconds = totalSeconds % 60
  return pad2(minutes) + ":" + pad2(seconds)
}

function progress(state) {
  if (!state || !state.durationMs || state.durationMs <= 0) return 0
  var remaining = Math.max(0, Math.min(state.durationMs, state.remainingMs || 0))
  var ratio = 1 - remaining / state.durationMs
  if (ratio < 0) return 0
  if (ratio > 1) return 1
  return ratio
}

function phaseLabel(phase) {
  if (phase === "short_break") return "小憩"
  if (phase === "long_break") return "休整"
  return "专注"
}

function statusLabel(state) {
  if (!state) return "准备专注"
  if (state.status === "paused") return phaseLabel(state.phase) + "已暂停"
  if (state.status === "running") return phaseLabel(state.phase) + "中"
  return "准备" + phaseLabel(state.phase)
}

function cloneState(state) {
  var goal = state.goal || ""
  return {
    phase: state.phase,
    status: state.status,
    durationMs: state.durationMs,
    remainingMs: state.remainingMs,
    endAtMs: state.endAtMs,
    completedInCycle: state.completedInCycle,
    goal: goal,
    goalLocked: state.goalLocked === true && goal !== ""
  }
}

function pruneHistoryRecords(records, nowMs) {
  var list = Array.isArray(records) ? records : []
  var ref = new Date(typeof nowMs === "number" && isFinite(nowMs) ? nowMs : Date.now())
  var cutoffDate = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() - (RETENTION_DAYS - 1), 0, 0, 0, 0)
  var cutoffKey = dateKeyFor(cutoffDate.getTime())

  var perDay = {}
  var out = []
  for (var i = 0; i < list.length; i++) {
    var rec = list[i]
    if (!rec || typeof rec !== "object") continue
    var completedAtMs = Number(rec.completedAtMs)
    if (!isFinite(completedAtMs) || completedAtMs <= 0) continue
    var key = typeof rec.dateKey === "string" && /^\d{4}-\d{2}-\d{2}$/.test(rec.dateKey)
      ? rec.dateKey
      : dateKeyFor(completedAtMs)
    if (key < cutoffKey) continue
    var countForDay = perDay[key] || 0
    if (countForDay >= MAX_RECORDS_PER_DAY) continue
    perDay[key] = countForDay + 1

    out.push({
      id: typeof rec.id === "string" && rec.id.length > 0 && rec.id.length <= 64
        ? rec.id
        : String(completedAtMs) + "-" + i,
      dateKey: key,
      completedAtMs: Math.round(completedAtMs),
      minutes: clampInt(rec.minutes, 1, 180, 25),
      goal: sanitizeGoal(rec.goal)
    })
  }

  out.sort(function(a, b) { return a.completedAtMs - b.completedAtMs })
  return out
}

function appendRecord(history, completedAtMs, durationMs, goal, nowMs) {
  var prev = history && Array.isArray(history.records) ? history.records.slice() : []
  var ts = typeof completedAtMs === "number" && isFinite(completedAtMs) ? Math.round(completedAtMs) : Math.round(nowMs)
  var mins = clampInt(Math.round(durationMs / MIN_MS), 1, 180, 25)
  prev.push({
    id: String(ts) + "-" + prev.length,
    dateKey: dateKeyFor(ts),
    completedAtMs: ts,
    minutes: mins,
    goal: sanitizeGoal(goal)
  })
  return {
    version: 1,
    records: pruneHistoryRecords(prev, nowMs)
  }
}

function start(state, settings, nowMs) {
  var s = normalizeSettings(settings)
  var next = cloneState(state || createInitialState(s))
  if (next.status === "running") return next

  var now = typeof nowMs === "number" && isFinite(nowMs) ? nowMs : Date.now()
  if (next.status === "idle") {
    next.durationMs = phaseDurationMs(next.phase, s)
    next.remainingMs = next.durationMs
  } else {
    next.remainingMs = Math.max(1000, next.remainingMs || phaseDurationMs(next.phase, s))
  }
  next.status = "running"
  next.endAtMs = now + next.remainingMs
  return next
}

function pause(state, nowMs) {
  var next = cloneState(state)
  if (next.status !== "running") return next
  var now = typeof nowMs === "number" && isFinite(nowMs) ? nowMs : Date.now()
  next.remainingMs = Math.max(0, (next.endAtMs || now) - now)
  next.endAtMs = null
  next.status = "paused"
  return next
}

function toggle(state, settings, nowMs) {
  if (state && state.status === "running") return pause(state, nowMs)
  return start(state, settings, nowMs)
}

function reset(state, settings) {
  var s = normalizeSettings(settings)
  var next = cloneState(state || createInitialState(s))
  var dur = phaseDurationMs(next.phase, s)
  next.status = "idle"
  next.durationMs = dur
  next.remainingMs = dur
  next.endAtMs = null
  next.goal = ""
  next.goalLocked = false
  return next
}

function skip(state, settings) {
  var s = normalizeSettings(settings)
  var next = cloneState(state || createInitialState(s))
  if (next.phase === "focus") {
    // Skipping focus never counts as a completed pomodoro, and clears the current focus goal.
    next.phase = "short_break"
    next.goal = ""
    next.goalLocked = false
  } else if (next.phase === "long_break") {
    next.completedInCycle = 0
    next.phase = "focus"
  } else {
    next.phase = "focus"
  }
  var dur = phaseDurationMs(next.phase, s)
  next.status = "idle"
  next.durationMs = dur
  next.remainingMs = dur
  next.endAtMs = null
  return next
}

function selectPhase(state, phase, settings) {
  if (!validPhase(phase)) return cloneState(state)
  var s = normalizeSettings(settings)
  var next = cloneState(state || createInitialState(s))
  if (next.phase === "focus" && phase !== "focus") {
    next.goal = ""
    next.goalLocked = false
  }
  if (next.phase === "long_break" && phase === "focus" && next.completedInCycle >= s.roundsBeforeLongBreak) {
    next.completedInCycle = 0
  }
  next.phase = phase
  var dur = phaseDurationMs(phase, s)
  next.status = "idle"
  next.durationMs = dur
  next.remainingMs = dur
  next.endAtMs = null
  return next
}

function setGoal(state, rawGoal) {
  var next = cloneState(state)
  if (next.goalLocked) return next
  next.goal = sanitizeGoal(rawGoal)
  return next
}

function confirmGoal(state, rawGoal) {
  var next = cloneState(state)
  if (next.goalLocked) return next
  var clean = sanitizeGoal(rawGoal)
  next.goal = clean
  next.goalLocked = clean.length > 0
  return next
}

function replaceGoal(state, rawGoal) {
  var next = cloneState(state)
  var clean = sanitizeGoal(rawGoal)
  next.goal = clean
  next.goalLocked = clean.length > 0
  return next
}

function applySettings(state, rawSettings) {
  var s = normalizeSettings(rawSettings)
  var next = cloneState(state || createInitialState(s))
  if (next.completedInCycle > s.roundsBeforeLongBreak) {
    next.completedInCycle = s.roundsBeforeLongBreak
  }
  if (next.status === "idle") {
    var dur = phaseDurationMs(next.phase, s)
    next.durationMs = dur
    next.remainingMs = dur
  }
  return next
}

function todaySummary(history, nowMs) {
  var key = dateKeyFor(nowMs)
  var list = history && Array.isArray(history.records) ? history.records : []
  var matched = []
  var minutes = 0
  for (var i = 0; i < list.length; i++) {
    var rec = list[i]
    if (rec && rec.dateKey === key) {
      matched.push(rec)
      minutes += rec.minutes
    }
  }
  matched.sort(function(a, b) { return b.completedAtMs - a.completedAtMs })
  return {
    dateKey: key,
    count: matched.length,
    minutes: minutes,
    records: matched
  }
}

function recentDaysSummary(history, nowMs, days) {
  var countDays = clampInt(days, 1, RETENTION_DAYS, 7)
  var ref = new Date(typeof nowMs === "number" && isFinite(nowMs) ? nowMs : Date.now())
  var list = history && Array.isArray(history.records) ? history.records : []
  var buckets = {}

  for (var i = 0; i < list.length; i++) {
    var rec = list[i]
    if (!rec || !rec.dateKey) continue
    if (!buckets[rec.dateKey]) buckets[rec.dateKey] = { count: 0, minutes: 0 }
    buckets[rec.dateKey].count += 1
    buckets[rec.dateKey].minutes += rec.minutes
  }

  var result = []
  for (var offset = 0; offset < countDays; offset++) {
    var d = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() - offset, 12, 0, 0, 0)
    var key = dateKeyFor(d.getTime())
    var bucket = buckets[key] || { count: 0, minutes: 0 }
    var label = offset === 0 ? "今天" : (offset === 1 ? "昨天" : pad2(d.getMonth() + 1) + "/" + pad2(d.getDate()))
    result.push({
      dateKey: key,
      label: label,
      isToday: offset === 0,
      count: bucket.count,
      minutes: bucket.minutes
    })
  }
  return result
}

function tick(state, history, settings, nowMs) {
  var s = normalizeSettings(settings)
  var current = cloneState(state || createInitialState(s))
  var hist = history && Array.isArray(history.records) ? history : createInitialHistory()

  if (current.status !== "running") {
    return { state: current, history: hist, event: null }
  }

  var now = typeof nowMs === "number" && isFinite(nowMs) ? nowMs : Date.now()
  var endAt = typeof current.endAtMs === "number" && isFinite(current.endAtMs) ? current.endAtMs : now
  var left = endAt - now

  if (left > 0) {
    current.remainingMs = left
    return { state: current, history: hist, event: null }
  }

  var completedPhase = current.phase
  var nextHistory = hist
  var nextPhase = "focus"
  var autoStart = false
  var title = ""
  var body = ""

  if (completedPhase === "focus") {
    nextHistory = appendRecord(hist, endAt, current.durationMs, current.goal, now)
    current.completedInCycle = current.completedInCycle + 1
    if (current.completedInCycle >= s.roundsBeforeLongBreak) {
      nextPhase = "long_break"
    } else {
      nextPhase = "short_break"
    }
    autoStart = s.autoStartBreak === true

    var today = todaySummary(nextHistory, now)
    var finishedToday = dateKeyFor(endAt) === today.dateKey
    title = finishedToday
      ? "专注完成 · 今日第 " + today.count + " 个番茄"
      : "专注已完成"
    var nextHint = nextPhase === "long_break"
      ? (autoStart ? "已自动开始休整，充分回血（" + s.longBreakMinutes + " 分钟）" : "好好休整一下（" + s.longBreakMinutes + " 分钟）")
      : (autoStart ? "已自动开始小憩，放松片刻（" + s.shortBreakMinutes + " 分钟）" : "小憩片刻（" + s.shortBreakMinutes + " 分钟）")
    body = current.goal ? "目标：" + escapeMarkup(current.goal) + "\n" + nextHint : nextHint
    current.goal = ""
    current.goalLocked = false
  } else {
    if (completedPhase === "long_break") {
      current.completedInCycle = 0
    }
    nextPhase = "focus"
    autoStart = s.autoStartFocus === true
    title = completedPhase === "long_break" ? "休整结束" : "小憩结束"
    var focusHint = autoStart
      ? "已自动开启下一轮专注（" + s.focusMinutes + " 分钟）"
      : "歇好了，准备下一轮专注（" + s.focusMinutes + " 分钟）"
    body = current.goal ? "继续专注：" + escapeMarkup(current.goal) + "\n" + focusHint : focusHint
  }

  var nextDur = phaseDurationMs(nextPhase, s)
  current.phase = nextPhase
  current.durationMs = nextDur
  current.remainingMs = nextDur
  if (autoStart) {
    current.status = "running"
    current.endAtMs = now + nextDur
  } else {
    current.status = "idle"
    current.endAtMs = null
  }

  return {
    state: current,
    history: nextHistory,
    event: {
      type: "completed",
      completedPhase: completedPhase,
      nextPhase: nextPhase,
      autoStarted: autoStart,
      notificationTitle: title,
      notificationBody: body
    }
  }
}

function serializeState(state) {
  var goal = sanitizeGoal(state.goal)
  return JSON.stringify({
    version: 1,
    phase: state.phase,
    status: state.status,
    durationMs: state.durationMs,
    remainingMs: state.remainingMs,
    endAtMs: state.endAtMs,
    completedInCycle: state.completedInCycle,
    goal: goal,
    goalLocked: state.goalLocked === true && goal !== ""
  })
}

function deserializeState(rawJson, settings, nowMs) {
  var s = normalizeSettings(settings)
  var fallback = createInitialState(s)
  if (typeof rawJson !== "string" || !rawJson.trim()) return fallback

  var parsed
  try {
    parsed = JSON.parse(rawJson)
  } catch (e) {
    return fallback
  }
  if (!parsed || typeof parsed !== "object") return fallback

  var phase = validPhase(parsed.phase) ? parsed.phase : "focus"
  var status = (parsed.status === "idle" || parsed.status === "running" || parsed.status === "paused")
    ? parsed.status
    : "idle"
  var defaultDur = phaseDurationMs(phase, s)
  var durationMs = clampInt(parsed.durationMs, MIN_MS, 180 * MIN_MS, defaultDur)
  var completedInCycle = clampInt(parsed.completedInCycle, 0, s.roundsBeforeLongBreak, 0)
  var goal = sanitizeGoal(parsed.goal)
  var goalLocked = parsed.goalLocked === true && goal !== ""
  var now = typeof nowMs === "number" && isFinite(nowMs) ? nowMs : Date.now()

  if (status === "running") {
    var endAtMs = Number(parsed.endAtMs)
    if (!isFinite(endAtMs) || endAtMs <= 0) {
      return {
        phase: phase,
        status: "idle",
        durationMs: defaultDur,
        remainingMs: defaultDur,
        endAtMs: null,
        completedInCycle: completedInCycle,
        goal: goal,
        goalLocked: goalLocked
      }
    }
    return {
      phase: phase,
      status: "running",
      durationMs: durationMs,
      remainingMs: Math.max(0, endAtMs - now),
      endAtMs: endAtMs,
      completedInCycle: completedInCycle,
      goal: goal,
      goalLocked: goalLocked
    }
  }

  if (status === "paused") {
    var remainingMs = clampInt(parsed.remainingMs, 1000, durationMs, durationMs)
    return {
      phase: phase,
      status: "paused",
      durationMs: durationMs,
      remainingMs: remainingMs,
      endAtMs: null,
      completedInCycle: completedInCycle,
      goal: goal,
      goalLocked: goalLocked
    }
  }

  return {
    phase: phase,
    status: "idle",
    durationMs: defaultDur,
    remainingMs: defaultDur,
    endAtMs: null,
    completedInCycle: completedInCycle,
    goal: goal,
    goalLocked: goalLocked
  }
}

function serializeHistory(history) {
  var list = history && Array.isArray(history.records) ? history.records : []
  return JSON.stringify({
    version: 1,
    records: list
  })
}

function deserializeHistory(rawJson, nowMs) {
  if (typeof rawJson !== "string" || !rawJson.trim()) return createInitialHistory()
  var parsed
  try {
    parsed = JSON.parse(rawJson)
  } catch (e) {
    return createInitialHistory()
  }
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.records)) {
    return createInitialHistory()
  }
  return {
    version: 1,
    records: pruneHistoryRecords(parsed.records, nowMs)
  }
}

function soundCommandArgs(settings) {
  var s = normalizeSettings(settings)
  if (!s.soundEnabled) return null
  var path = s.customSoundPath || DEFAULT_SOUND_PATH
  return ["pw-play", path]
}

function statusSnapshot(state, history, settings, nowMs) {
  var st = state || createInitialState(settings)
  var s = normalizeSettings(settings)
  var today = todaySummary(history, nowMs)
  return {
    phase: st.phase,
    phaseLabel: phaseLabel(st.phase),
    status: st.status,
    statusLabel: statusLabel(st),
    remainingSeconds: Math.ceil(Math.max(0, st.remainingMs) / 1000),
    formattedTime: formatTime(st.remainingMs),
    goal: st.goal,
    goalLocked: st.goalLocked === true,
    completedInCycle: st.completedInCycle,
    roundsBeforeLongBreak: s.roundsBeforeLongBreak,
    todayCount: today.count,
    todayMinutes: today.minutes
  }
}

if (typeof module !== "undefined") {
  module.exports = {
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    DEFAULT_SOUND_PATH: DEFAULT_SOUND_PATH,
    MAX_GOAL_LENGTH: MAX_GOAL_LENGTH,
    RETENTION_DAYS: RETENTION_DAYS,
    normalizeSettings: normalizeSettings,
    sanitizeGoal: sanitizeGoal,
    sanitizeSoundPath: sanitizeSoundPath,
    escapeMarkup: escapeMarkup,
    phaseDurationMs: phaseDurationMs,
    createInitialState: createInitialState,
    createInitialHistory: createInitialHistory,
    dateKeyFor: dateKeyFor,
    formatClockTime: formatClockTime,
    formatTime: formatTime,
    progress: progress,
    phaseLabel: phaseLabel,
    statusLabel: statusLabel,
    start: start,
    pause: pause,
    toggle: toggle,
    reset: reset,
    skip: skip,
    selectPhase: selectPhase,
    setGoal: setGoal,
    confirmGoal: confirmGoal,
    replaceGoal: replaceGoal,
    applySettings: applySettings,
    todaySummary: todaySummary,
    recentDaysSummary: recentDaysSummary,
    tick: tick,
    serializeState: serializeState,
    deserializeState: deserializeState,
    serializeHistory: serializeHistory,
    deserializeHistory: deserializeHistory,
    soundCommandArgs: soundCommandArgs,
    statusSnapshot: statusSnapshot
  }
}
