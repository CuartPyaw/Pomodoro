import QtQuick
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Commons as Commons
import "PomodoroModel.js" as Model

Item {
  id: service

  property var shell: null

  readonly property string homeDir: Quickshell.env("HOME")
  readonly property string stateDir: homeDir ? (homeDir + "/.local/state/omarchy/pomodoro") : ""

  property bool storeReady: false
  property bool stateLoaded: false
  property bool historyLoaded: false
  property bool dirtyState: false
  property bool dirtyHistory: false

  property var settings: Model.normalizeSettings({})
  property var timerState: Model.createInitialState(settings)
  property var history: Model.createInitialHistory()
  property double clockNowMs: Date.now()
  property var panels: []

  property color shortBreakColor: Model.DEFAULT_THEME_COLORS.shortBreak
  property color longBreakColor: Model.DEFAULT_THEME_COLORS.longBreak

  // Exposed reactive properties for BarWidget / Panel bindings.
  readonly property string phase: timerState.phase
  readonly property string status: timerState.status
  readonly property real remainingMs: timerState.remainingMs
  readonly property real durationMs: timerState.durationMs
  readonly property string formattedTime: Model.formatTime(timerState.remainingMs)
  readonly property real progressFraction: Model.progress(timerState)
  readonly property int completedInCycle: timerState.completedInCycle
  readonly property string goal: timerState.goal
  readonly property bool goalLocked: timerState.goalLocked === true
  readonly property string phaseText: Model.phaseLabel(timerState.phase)
  readonly property string statusText: Model.statusLabel(timerState)

  readonly property var todayStats: Model.todaySummary(history, clockNowMs)
  readonly property int todayCount: todayStats.count
  readonly property int todayMinutes: todayStats.minutes
  readonly property var todayRecords: todayStats.records
  readonly property var recentDays: Model.recentDaysSummary(history, clockNowMs, 7)

  // --- Panel registration for multi-monitor-safe IPC ---

  function registerPanel(panelItem) {
    if (!panelItem) return
    if (panels.indexOf(panelItem) === -1) {
      var next = panels.slice()
      next.push(panelItem)
      panels = next
    }
  }

  function unregisterPanel(panelItem) {
    var idx = panels.indexOf(panelItem)
    if (idx === -1) return
    var next = panels.slice()
    next.splice(idx, 1)
    panels = next
  }

  function togglePrimaryPanel() {
    for (var i = 0; i < panels.length; i++) {
      if (panels[i] && panels[i].opened) {
        panels[i].close()
        return
      }
    }
    if (panels.length > 0 && panels[0]) panels[0].open()
  }

  function openPrimaryPanel() {
    for (var i = 0; i < panels.length; i++) {
      if (panels[i] && panels[i].opened) return
    }
    if (panels.length > 0 && panels[0]) panels[0].open()
  }

  function closeAllPanels() {
    for (var i = 0; i < panels.length; i++) {
      if (panels[i] && panels[i].opened) panels[i].close()
    }
  }

  // --- Settings synchronization ---

  function syncSettings(rawSettings) {
    var normalized = Model.normalizeSettings(rawSettings)
    settings = normalized
    timerState = Model.applySettings(timerState, normalized)
    if (stateLoaded) scheduleSave(true, false)
  }

  // --- Timer actions ---

  function refreshClock() {
    clockNowMs = Date.now()
  }

  function start() {
    var now = Date.now()
    clockNowMs = now
    timerState = Model.start(timerState, settings, now)
    scheduleSave(true, false)
  }

  function pause() {
    var now = Date.now()
    clockNowMs = now
    timerState = Model.pause(timerState, now)
    scheduleSave(true, false)
  }

  function toggleTimer() {
    var now = Date.now()
    clockNowMs = now
    timerState = Model.toggle(timerState, settings, now)
    scheduleSave(true, false)
  }

  function reset() {
    clockNowMs = Date.now()
    timerState = Model.reset(timerState, settings)
    scheduleSave(true, false)
  }

  function skip() {
    var now = Date.now()
    clockNowMs = now
    var res = Model.skip(timerState, history, settings, now)
    timerState = res.state
    if (res.history !== history) {
      history = res.history
    }
    if (res.event) {
      scheduleSave(true, res.event.completedPhase === "focus")
      sendNotification(res.event.notificationTitle, res.event.notificationBody)
      playSound()
    } else {
      scheduleSave(true, false)
    }
  }

  function setGoal(rawGoal) {
    var updated = Model.setGoal(timerState, rawGoal)
    if (updated.goal === timerState.goal && updated.goalLocked === timerState.goalLocked) return
    timerState = updated
    scheduleSave(true, false)
  }

  function confirmGoal(rawGoal) {
    var updated = Model.confirmGoal(timerState, rawGoal)
    if (updated.goal === timerState.goal && updated.goalLocked === timerState.goalLocked) return
    timerState = updated
    scheduleSave(true, false)
  }

  function replaceGoal(rawGoal) {
    var updated = Model.replaceGoal(timerState, rawGoal)
    if (updated.goal === timerState.goal && updated.goalLocked === timerState.goalLocked) return
    timerState = updated
    scheduleSave(true, false)
  }

  function reconcileTick() {
    var now = Date.now()
    clockNowMs = now
    if (timerState.status !== "running") return

    var res = Model.tick(timerState, history, settings, now)
    timerState = res.state
    if (res.history !== history) {
      history = res.history
    }
    if (res.event) {
      scheduleSave(true, res.event.completedPhase === "focus")
      sendNotification(res.event.notificationTitle, res.event.notificationBody)
      playSound()
    }
  }

  // --- Alerts (gentle, non-focus-stealing) ---

  function sendNotification(title, body) {
    var t = String(title || "番茄钟")
    var b = String(body || "")
    Quickshell.execDetached(["notify-send", "-a", "番茄钟", "-u", "normal", t, b])
  }

  function playSound() {
    var args = Model.soundCommandArgs(settings)
    if (!args) return
    Quickshell.execDetached(args)
  }

  // --- Persistence ---

  function scheduleSave(saveState, saveHistory) {
    if (saveState) dirtyState = true
    if (saveHistory) dirtyHistory = true
    saveTimer.restart()
  }

  function flushSaves() {
    if (!storeReady) return
    if (dirtyState && stateLoaded) {
      dirtyState = false
      stateFile.setText(Model.serializeState(timerState))
    }
    if (dirtyHistory && historyLoaded) {
      dirtyHistory = false
      historyFile.setText(Model.serializeHistory(history))
    }
  }

  function handleStateLoaded(text) {
    if (stateLoaded) return
    var now = Date.now()
    clockNowMs = now
    timerState = Model.deserializeState(text, settings, now)
    stateLoaded = true
    if (historyLoaded) reconcileTick()
    if (dirtyState) saveTimer.restart()
  }

  function handleHistoryLoaded(text) {
    if (historyLoaded) return
    var now = Date.now()
    clockNowMs = now
    history = Model.deserializeHistory(text, now)
    historyLoaded = true
    if (stateLoaded) reconcileTick()
    if (dirtyHistory) saveTimer.restart()
  }

  function loadThemeColors(raw) {
    var parsed = Model.parseThemePhaseColors(raw)
    shortBreakColor = parsed.shortBreak
    longBreakColor = parsed.longBreak
  }

  // Prepare private state directory once at startup (matches Omarchy's notification store pattern).
  Process {
    id: storePrepare
    running: service.stateDir !== ""
    command: [
      "bash", "-c",
      "umask 077\n" +
      "dir=$1\n" +
      "mkdir -p -- \"$dir\" && chmod 700 -- \"$dir\" || exit 1\n" +
      "for name in state.json history.json; do\n" +
      "  file=$dir/$name\n" +
      "  if [[ -L $file ]]; then rm -f -- \"$file\"; fi\n" +
      "  if [[ -f $file ]]; then chmod 600 -- \"$file\"; elif [[ ! -e $file ]]; then : >\"$file\"; fi\n" +
      "done\n",
      "_",
      service.stateDir
    ]
    onExited: function(code) {
      if (code === 0) {
        service.storeReady = true
      } else {
        // Still allow in-memory operation if filesystem prep fails.
        service.stateLoaded = true
        service.historyLoaded = true
      }
    }
  }

  FileView {
    id: stateFile
    path: service.storeReady ? (service.stateDir + "/state.json") : ""
    atomicWrites: true
    printErrors: false
    onLoaded: service.handleStateLoaded(text())
    onLoadFailed: service.handleStateLoaded("")
  }

  FileView {
    id: historyFile
    path: service.storeReady ? (service.stateDir + "/history.json") : ""
    atomicWrites: true
    printErrors: false
    onLoaded: service.handleHistoryLoaded(text())
    onLoadFailed: service.handleHistoryLoaded("")
  }

  FileView {
    id: themeColorsFile
    path: Commons.Color.currentThemePath ? (Commons.Color.currentThemePath + "/colors.toml") : ""
    watchChanges: true
    printErrors: false
    onLoaded: service.loadThemeColors(text())
    onFileChanged: reload()
    onLoadFailed: service.loadThemeColors("")
  }

  Timer {
    id: themeReloadTimer
    interval: 50
    repeat: false
    onTriggered: {
      if (themeColorsFile.path !== "") themeColorsFile.reload()
    }
  }

  Connections {
    target: Commons.Color
    function onAccentChanged() { themeReloadTimer.restart() }
    function onForegroundChanged() { themeReloadTimer.restart() }
    function onBackgroundChanged() { themeReloadTimer.restart() }
    function onWarningChanged() { themeReloadTimer.restart() }
    function onUrgentChanged() { themeReloadTimer.restart() }
    function onCurrentThemePathChanged() { themeReloadTimer.restart() }
  }

  Timer {
    id: saveTimer
    interval: 150
    repeat: false
    onTriggered: service.flushSaves()
  }

  // High-precision wall-clock tick while actively running; stopped when idle/paused.
  Timer {
    id: tickTimer
    interval: 250
    repeat: true
    running: service.status === "running"
    onTriggered: service.reconcileTick()
  }

  // Lightweight minute check so today's stats roll over naturally at 00:00 even when idle.
  Timer {
    id: dayRolloverTimer
    interval: 60000
    repeat: true
    running: true
    onTriggered: service.refreshClock()
  }

  // --- IPC Surface (omarchy-shell ziqi.pomodoro <method>) ---

  ShellIpc {
    target: "ziqi.pomodoro"

    function toggle(): void { service.togglePrimaryPanel() }
    function togglePanel(): void { service.togglePrimaryPanel() }
    function open(): void { service.openPrimaryPanel() }
    function show(): void { service.openPrimaryPanel() }
    function close(): void { service.closeAllPanels() }
    function hide(): void { service.closeAllPanels() }

    function toggleTimer(): void { service.toggleTimer() }
    function start(): void { service.start() }
    function pause(): void { service.pause() }
    function skip(): void { service.skip() }
    function reset(): void { service.reset() }
    function setGoal(text: string): void { service.setGoal(text) }
    function confirmGoal(text: string): void { service.confirmGoal(text) }
    function replaceGoal(text: string): void { service.replaceGoal(text) }

    function status(): string {
      service.refreshClock()
      return JSON.stringify(Model.statusSnapshot(service.timerState, service.history, service.settings, service.clockNowMs))
    }
  }
}
