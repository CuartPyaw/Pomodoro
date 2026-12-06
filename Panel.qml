import QtQuick
import QtQuick.Controls as QQC
import Quickshell
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "PomodoroModel.js" as Model

Panel {
  id: root
  moduleName: "ziqi.pomodoro"
  ipcTarget: "ziqi.pomodoro"
  // Service.qml owns the single ShellIpc target so multi-monitor bars never conflict.
  manageIpc: false

  readonly property var service: bar && bar.shell ? bar.shell.serviceFor("ziqi.pomodoro") : null

  readonly property string phase: service ? service.phase : "focus"
  readonly property string status: service ? service.status : "idle"
  readonly property string formattedTime: service ? service.formattedTime : "25:00"
  readonly property real progressFraction: service ? service.progressFraction : 0
  readonly property int completedInCycle: service ? service.completedInCycle : 0
  readonly property string goal: service ? service.goal : ""
  readonly property bool goalLocked: service ? service.goalLocked : false
  readonly property string statusText: service ? service.statusText : "准备专注"
  readonly property int todayCount: service ? service.todayCount : 0
  readonly property int todayMinutes: service ? service.todayMinutes : 0
  readonly property var todayRecords: service ? service.todayRecords : []
  readonly property var recentDays: service ? service.recentDays : []

  readonly property var effectiveSettings: Model.normalizeSettings(settings)
  readonly property bool isRunning: status === "running"
  readonly property bool isPaused: status === "paused"
  readonly property bool isIdle: status === "idle"
  readonly property bool isFocus: phase === "focus"
  readonly property bool isShortBreak: phase === "short_break"
  readonly property bool isLongBreak: phase === "long_break"
  readonly property bool canCompleteFocus: isFocus && !isIdle
  readonly property bool showBarTime: !isIdle && !button.vertical
  readonly property bool serviceReady: !!service && service.stateLoaded

  // Drawer-style reveal animation for the top-bar countdown (matches Omarchy's
  // native Tray drawer: smooth Bezier ease-out, slower entrance than exit,
  // automatic 0ms snap when animations are disabled via Style.duration()).
  readonly property int revealExpandDuration: 260
  readonly property int revealCollapseDuration: 180
  property real revealProgress: 0
  property bool revealReady: false
  // Freeze the retiring countdown text/weight while collapsing back to idle so
  // resetting from e.g. 12:34 doesn't flash 25:00 during the collapse motion.
  property string lastActiveTime: "25:00"
  property bool lastActiveBold: false

  readonly property string barCountdownText: showBarTime ? formattedTime : lastActiveTime
  readonly property bool barCountdownBold: showBarTime ? isRunning : lastActiveBold
  readonly property real barIconWidth: Math.ceil(barIcon.paintedWidth > 0 ? barIcon.paintedWidth : Style.bar.iconSize)
  readonly property real barCountdownGap: Style.space(5)
  readonly property real barCountdownWidth: Math.ceil(barCountdown.implicitWidth)
  readonly property real barDrawerTargetWidth: barCountdownGap + barCountdownWidth
  readonly property real barDrawerWidth: barDrawerTargetWidth * revealProgress
  readonly property real barCountdownGapWidth: barCountdownGap * revealProgress
  readonly property real barCountdownClipWidth: barCountdownWidth * revealProgress
  // Delay opacity slightly so digits fade in softly as they emerge past the gap.
  readonly property real barCountdownOpacity: Math.min(1, Math.max(0, (revealProgress - 0.12) / 0.88))

  // Smoothly interpolate the open-panel underline from Bar.qml's idle fallback
  // width (55% of iconSlot) to the full painted [icon + countdown] width so it
  // grows and shrinks in lockstep with the drawer.
  readonly property real idleIndicatorWidth: Math.max(Style.space(10), Math.round(Style.bar.iconSlot * 0.55))
  readonly property real activeIndicatorWidth: barIconWidth + barDrawerTargetWidth
  readonly property real openPanelIndicatorWidth: (!button.vertical && revealProgress > 0)
    ? (idleIndicatorWidth + (activeIndicatorWidth - idleIndicatorWidth) * revealProgress)
    : 0

  // 3-beat focus-start auto-close animation ("press -> pop -> retract").
  readonly property int focusClosePressDuration: 60
  readonly property int focusClosePopDuration: 90
  readonly property int focusCloseRetractDuration: 120
  readonly property real focusClosePressScale: 0.985
  readonly property real focusClosePopScale: 1.018
  readonly property real focusCloseRetractScale: focusCloseAttachedToCard ? 0.98 : 0.95
  readonly property real focusClosePopOffset: Style.space(6)
  readonly property real focusCloseRetractOffset: -Style.space(12)

  property string focusClosePhase: "idle" // "idle" | "pressing" | "popping" | "retracting"
  property bool focusCloseWaitingRelease: false
  property bool _closingForFocusRetract: false
  property real focusCloseScaleValue: 1.0
  property real focusCloseOffset: 0
  property Item focusCloseTransformTarget: null
  property bool focusCloseAttachedToCard: false
  readonly property bool focusCloseAnimating: focusClosePhase === "pressing" || focusClosePhase === "popping"
  readonly property string barPos: bar && bar.position ? bar.position : "top"
  readonly property real focusCloseOffsetX: barPos === "left"
    ? focusCloseOffset
    : (barPos === "right" ? -focusCloseOffset : 0)
  readonly property real focusCloseOffsetY: barPos === "bottom"
    ? -focusCloseOffset
    : (barPos === "top" ? focusCloseOffset : 0)

  property bool settingsOpen: false
  property bool statsExpanded: false
  property string statsTab: "today" // "today" | "week"

  readonly property color panelForeground: bar ? bar.foreground : Commons.Color.foreground
  readonly property color dimForeground: Qt.darker(panelForeground, 1.45)
  readonly property string uiFont: bar ? bar.fontFamily : Style.font.family

  readonly property color shortBreakColor: service ? service.shortBreakColor : Model.DEFAULT_THEME_COLORS.shortBreak
  readonly property color longBreakColor: service ? service.longBreakColor : Model.DEFAULT_THEME_COLORS.longBreak
  readonly property color phaseColor: {
    if (isShortBreak) return shortBreakColor
    if (isLongBreak) return longBreakColor
    return Commons.Color.accent
  }

  readonly property string barGlyph: {
    if (isPaused) return "󰏤"
    if (isIdle) return "󰔛"
    if (isShortBreak) return "󰅶"
    if (isLongBreak) return "󰒹"
    return "󰔛"
  }

  readonly property color barAccentColor: {
    if (isIdle) return root.barForeground
    return root.phaseColor
  }

  function persistSettings(patch) {
    var merged = Object.assign({}, effectiveSettings, patch || {})
    var normalized = Model.normalizeSettings(merged)
    root.settings = normalized
    if (root.service) root.service.syncSettings(normalized)
    if (root.bar && root.bar.shell) root.bar.shell.updateEntryInline(root.moduleName, normalized)
  }

  function syncSettingsToService() {
    if (root.service) root.service.syncSettings(root.settings)
  }

  function captureActiveCountdown() {
    if (!service || !service.timerState || service.timerState.status === "idle" || button.vertical) return
    lastActiveTime = service.formattedTime
    lastActiveBold = service.status === "running"
  }

  function syncRevealImmediate() {
    revealAnimation.stop()
    captureActiveCountdown()
    revealProgress = showBarTime ? 1 : 0
  }

  function attachFocusCloseTransform(contentItem) {
    if (!contentItem) return
    var loader = contentItem.parent
    var holder = loader ? loader.parent : null
    var maybeCard = holder ? holder.parent : null
    var isCard = !!(maybeCard && typeof maybeCard.shown === "number" && "borderSpec" in maybeCard)
    var target = isCard ? maybeCard : contentItem
    if (focusCloseTransformTarget === target) return
    target.transform.push(focusCloseScale)
    target.transform.push(focusCloseTranslate)
    focusCloseTransformTarget = target
    focusCloseAttachedToCard = isCard
  }

  function stopFocusCloseAnimations() {
    focusPressAnim.stop()
    focusPopAnim.stop()
    focusRetractAnim.stop()
  }

  function resetFocusCloseTransform() {
    stopFocusCloseAnimations()
    focusClosePhase = "idle"
    focusCloseWaitingRelease = false
    focusCloseScaleValue = 1.0
    focusCloseOffset = 0
  }

  function cancelFocusCloseAnimation() {
    resetFocusCloseTransform()
  }

  function beginFocusClose(waitForSpaceRelease) {
    attachFocusCloseTransform(panel.loadedContent)
    if (Style.duration(focusClosePressDuration) <= 0 && Style.duration(focusClosePopDuration) <= 0) {
      resetFocusCloseTransform()
      if (!waitForSpaceRelease && root.opened) root.close()
      return
    }
    stopFocusCloseAnimations()
    focusCloseScaleValue = 1.0
    focusCloseOffset = 0
    focusCloseWaitingRelease = !!waitForSpaceRelease
    focusClosePhase = "pressing"
    if (Style.duration(focusClosePressDuration) > 0) {
      focusPressAnim.restart()
    } else if (!waitForSpaceRelease) {
      startFocusPop()
    }
  }

  function releaseFocusCloseHold() {
    focusCloseWaitingRelease = false
    if (focusClosePhase !== "pressing" || Style.duration(focusClosePopDuration) <= 0) {
      resetFocusCloseTransform()
      if (root.opened) root.close()
      return
    }
    if (!focusPressAnim.running) {
      startFocusPop()
    }
  }

  function startFocusPop() {
    if (!root.opened || focusClosePhase !== "pressing") {
      resetFocusCloseTransform()
      return
    }
    focusClosePhase = "popping"
    if (Style.duration(focusClosePopDuration) <= 0) {
      startFocusRetract()
      return
    }
    focusPopAnim.restart()
  }

  function startFocusRetract() {
    if (!root.opened || focusClosePhase !== "popping") {
      resetFocusCloseTransform()
      return
    }
    _closingForFocusRetract = true
    root.close()
    _closingForFocusRetract = false
    focusClosePhase = "retracting"
    if (Style.duration(focusCloseRetractDuration) <= 0) {
      resetFocusCloseTransform()
      return
    }
    focusRetractAnim.restart()
  }

  function animateReveal(shown) {
    revealAnimation.stop()
    var target = shown ? 1 : 0
    if (!revealReady || button.vertical) {
      revealProgress = target
      return
    }
    var baseDuration = shown ? revealExpandDuration : revealCollapseDuration
    var dist = Math.abs(target - revealProgress)
    var duration = Style.duration(Math.round(baseDuration * dist))
    if (duration <= 0) {
      revealProgress = target
      return
    }
    revealAnimation.to = target
    revealAnimation.duration = duration
    revealAnimation.start()
  }

  onServiceChanged: {
    if (service) {
      service.registerPanel(root)
      syncSettingsToService()
    }
  }

  onServiceReadyChanged: {
    if (serviceReady && !revealReady) {
      syncRevealImmediate()
      revealReady = true
    }
  }

  onFormattedTimeChanged: captureActiveCountdown()
  onPhaseChanged: captureActiveCountdown()
  onStatusChanged: captureActiveCountdown()

  onShowBarTimeChanged: {
    captureActiveCountdown()
    animateReveal(showBarTime)
  }

  onSettingsChanged: syncSettingsToService()

  onOpenedChanged: {
    if (opened) {
      cancelFocusCloseAnimation()
      if (service) service.refreshClock()
      if (panel.loadedContent && typeof panel.loadedContent.prepareOnOpen === "function") {
        panel.loadedContent.prepareOnOpen()
      }
    } else {
      if (panel.loadedContent && typeof panel.loadedContent.clearPendingSpaceClose === "function") {
        panel.loadedContent.clearPendingSpaceClose()
      }
      if (panel.loadedContent && typeof panel.loadedContent.cancelLockedGoalEdit === "function") {
        panel.loadedContent.cancelLockedGoalEdit()
      }
      if (panel.loadedContent && typeof panel.loadedContent.resetTodayRecordsScroll === "function") {
        panel.loadedContent.resetTodayRecordsScroll()
      }
      if (settingsOpen && panel.loadedContent && typeof panel.loadedContent.closeSettings === "function") {
        panel.loadedContent.closeSettings()
      } else {
        settingsOpen = false
      }
      if (!_closingForFocusRetract) {
        cancelFocusCloseAnimation()
      }
    }
  }

  Component.onCompleted: {
    if (service) {
      service.registerPanel(root)
      syncSettingsToService()
    }
    if (serviceReady) {
      syncRevealImmediate()
      revealReady = true
    }
  }

  Component.onDestruction: {
    stopFocusCloseAnimations()
    if (service) service.unregisterPanel(root)
  }

  Scale {
    id: focusCloseScale
    origin.x: root.focusCloseTransformTarget ? root.focusCloseTransformTarget.width / 2 : 0
    origin.y: root.focusCloseTransformTarget ? root.focusCloseTransformTarget.height / 2 : 0
    xScale: root.focusCloseScaleValue
    yScale: root.focusCloseScaleValue
  }

  Translate {
    id: focusCloseTranslate
    x: root.focusCloseOffsetX
    y: root.focusCloseOffsetY
  }

  ParallelAnimation {
    id: focusPressAnim
    NumberAnimation {
      target: root
      property: "focusCloseScaleValue"
      to: root.focusClosePressScale
      duration: Style.duration(root.focusClosePressDuration)
      easing.type: Easing.OutCubic
    }
    NumberAnimation {
      target: root
      property: "focusCloseOffset"
      to: 0
      duration: Style.duration(root.focusClosePressDuration)
      easing.type: Easing.OutCubic
    }
    onFinished: {
      if (root.focusClosePhase === "pressing" && !root.focusCloseWaitingRelease) {
        root.startFocusPop()
      }
    }
  }

  ParallelAnimation {
    id: focusPopAnim
    NumberAnimation {
      target: root
      property: "focusCloseScaleValue"
      to: root.focusClosePopScale
      duration: Style.duration(root.focusClosePopDuration)
      easing.type: Easing.OutCubic
    }
    NumberAnimation {
      target: root
      property: "focusCloseOffset"
      to: root.focusClosePopOffset
      duration: Style.duration(root.focusClosePopDuration)
      easing.type: Easing.OutCubic
    }
    onFinished: {
      if (root.focusClosePhase === "popping") {
        root.startFocusRetract()
      }
    }
  }

  ParallelAnimation {
    id: focusRetractAnim
    NumberAnimation {
      target: root
      property: "focusCloseScaleValue"
      to: root.focusCloseRetractScale
      duration: Style.duration(root.focusCloseRetractDuration)
      easing.type: Easing.InQuad
    }
    NumberAnimation {
      target: root
      property: "focusCloseOffset"
      to: root.focusCloseRetractOffset
      duration: Style.duration(root.focusCloseRetractDuration)
      easing.type: Easing.InQuad
    }
    onFinished: {
      if (root.focusClosePhase === "retracting") {
        root.resetFocusCloseTransform()
      }
    }
  }

  NumberAnimation {
    id: revealAnimation
    target: root
    property: "revealProgress"
    easing.type: Easing.Bezier
    easing.bezierCurve: Style.easeOut
  }

  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  // --- Bar Trigger ---

  WidgetButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    labelVisible: false
    hasVisualContent: true
    dimmed: root.isPaused
    fixedWidth: vertical ? -1 : (Style.bar.iconSlot + root.barDrawerWidth)
    fixedHeight: vertical ? Style.bar.iconSlot : -1

    onPressed: function(mouseButton) {
      if (mouseButton === Qt.MiddleButton) {
        if (root.service) root.service.toggleTimer()
      } else if (mouseButton === Qt.RightButton) {
        if (!root.service) return
        if (root.isIdle) root.service.start()
        else root.service.skip()
      } else {
        root.toggle()
      }
    }

    // Anchor the popup under the icon slot rather than the expanding [icon + countdown]
    // button width, without inheriting barContent's pressScale jitter.
    Item {
      id: panelAnchor
      x: 0
      y: 0
      width: button.vertical ? parent.width : Style.bar.iconSlot
      height: parent.height
    }

    Item {
      id: barContent
      anchors.centerIn: parent
      width: root.barIconWidth + root.barDrawerWidth
      height: Math.max(Style.bar.iconCanvas, barCountdown.implicitHeight)
      scale: button.pressScale

      Item {
        id: barIconWrap
        x: 0
        width: root.barIconWidth
        height: Style.bar.iconCanvas
        anchors.verticalCenter: parent.verticalCenter

        OpticalGlyph {
          id: barIcon
          width: Style.bar.iconCanvas
          height: Style.bar.iconCanvas
          anchors.centerIn: parent
          text: root.barGlyph
          fontFamily: button.fontFamily
          fontSize: Style.bar.iconFont
          paintedSize: Style.bar.iconSize
          color: root.barAccentColor

          Behavior on color {
            enabled: !root.bar || root.bar.foregroundAnimationEnabled
            ColorAnimation { duration: Style.duration(160) }
          }
        }
      }

      Item {
        id: countdownDrawer
        x: barIconWrap.width + root.barCountdownGapWidth
        width: root.barCountdownClipWidth
        height: parent.height
        anchors.verticalCenter: parent.verticalCenter
        clip: true
        opacity: root.barCountdownOpacity

        Text {
          id: barCountdown
          x: countdownDrawer.width - root.barCountdownWidth
          textFormat: Text.PlainText
          text: root.barCountdownText
          color: root.barAccentColor
          font.family: button.fontFamily
          font.pixelSize: Style.font.body
          font.bold: root.barCountdownBold
          renderType: Text.NativeRendering
          anchors.verticalCenter: parent.verticalCenter

          Behavior on color {
            enabled: !root.bar || root.bar.foregroundAnimationEnabled
            ColorAnimation { duration: Style.duration(160) }
          }
        }
      }
    }
  }

  // --- KeyboardPanel Popup ---

  KeyboardPanel {
    id: panel
    anchorItem: panelAnchor
    owner: root
    bar: root.bar
    open: root.opened
    focusTarget: panel.loadedContent
      ? (panel.loadedContent.initialFocusTarget || panel.loadedContent)
      : null
    contentWidth: panel.fittedContentWidth(Style.space(340))
    contentHeight: panel.fittedContentHeight(panel.loadedContentHeight)

    content: PanelKeyCatcher {
      id: keyCatcher
      anchors.fill: parent
      implicitHeight: mainColumn.implicitHeight

      property bool editingLockedGoal: false
      property bool pendingCursorToEnd: false
      property bool pendingCloseOnSpaceRelease: false
      property bool _activateFromReturn: false
      readonly property bool showingGoalInput: root.isFocus && (!root.goalLocked || editingLockedGoal)
      readonly property bool shouldAutoFocusGoal: root.isFocus && root.isIdle && !root.goalLocked && !root.settingsOpen
      readonly property Item initialFocusTarget: shouldAutoFocusGoal ? goalInput : keyCatcher

      readonly property bool textInputFocused: (showingGoalInput && goalInput.activeFocus)
        || customSoundInput.activeFocus
        || focusMinutesField.field.activeFocus
        || shortBreakField.field.activeFocus
        || longBreakField.field.activeFocus
        || roundsField.field.activeFocus

      blocked: textInputFocused || pendingCloseOnSpaceRelease || root.focusCloseAnimating

      Keys.onPressed: function(event) {
        if (pendingCloseOnSpaceRelease || root.focusCloseAnimating) {
          if (event.key === Qt.Key_Escape) {
            event.accepted = true
            pendingCloseOnSpaceRelease = false
            root.cancelFocusCloseAnimation()
            if (root.opened) root.close()
          } else {
            event.accepted = true
          }
        }
      }

      Keys.onReleased: function(event) {
        if (!pendingCloseOnSpaceRelease) return
        if (event.key === Qt.Key_Space && !event.isAutoRepeat) {
          event.accepted = true
          pendingCloseOnSpaceRelease = false
          root.releaseFocusCloseHold()
        } else {
          event.accepted = true
        }
      }

      onActiveFocusChanged: {
        if (!activeFocus && pendingCloseOnSpaceRelease) {
          pendingCloseOnSpaceRelease = false
          root.cancelFocusCloseAnimation()
          if (root.opened) root.close()
        }
      }

      Component.onCompleted: {
        root.attachFocusCloseTransform(keyCatcher)
        if (root.opened) prepareOnOpen()
      }

      onCloseRequested: {
        if (root.settingsOpen) keyCatcher.closeSettings()
        else root.close()
      }

      onReturnRequested: _activateFromReturn = true

      onActivateRequested: {
        var fromSpace = !keyCatcher._activateFromReturn
        keyCatcher._activateFromReturn = false
        if (!root.settingsOpen) keyCatcher.toggleTimerFromPanel(fromSpace)
      }

      onTabRequested: {
        if (!root.settingsOpen) root.statsExpanded = !root.statsExpanded
      }

      onMoveRequested: function(dx, dy) {
        if (root.settingsOpen || !root.statsExpanded) return
        if (dx !== 0) {
          root.statsTab = dx < 0 ? "today" : "week"
        } else if (dy !== 0 && root.statsTab === "today") {
          todayRecordsFlick.scrollByStep(dy > 0 ? 1 : -1)
        }
      }

      onTextKey: function(t, modifiers) {
        if (modifiers & (Qt.ControlModifier | Qt.AltModifier | Qt.MetaModifier)) return
        if (t === ",") {
          if (root.settingsOpen) keyCatcher.closeSettings()
          else keyCatcher.openSettings()
          return
        }
        if (root.settingsOpen || !root.service) return
        var lower = t.toLowerCase()
        if (lower === "i" || t === "/") {
          if (root.isFocus) keyCatcher.enterGoalInput()
        } else if (lower === "r") {
          keyCatcher.editingLockedGoal = false
          root.service.reset()
          goalInput.text = root.goal
        } else if (lower === "s") {
          keyCatcher.skipOrCompleteFromPanel()
        } else if (lower === "m") {
          root.persistSettings({ soundEnabled: !root.effectiveSettings.soundEnabled })
        }
      }

      function resetTodayRecordsScroll() {
        todayRecordsFlick.resetScroll()
      }

      function clearPendingSpaceClose() {
        pendingCloseOnSpaceRelease = false
        _activateFromReturn = false
      }

      function prepareOnOpen() {
        clearPendingSpaceClose()
        if (!shouldAutoFocusGoal) {
          pendingCursorToEnd = false
          return
        }
        if (goalInput.activeFocus) {
          pendingCursorToEnd = false
          goalInput.cursorPosition = goalInput.text.length
        } else {
          pendingCursorToEnd = true
        }
      }

      function commitGoal() {
        if (root.isFocus && !root.goalLocked && !editingLockedGoal && root.service) {
          root.service.setGoal(goalInput.text)
        }
      }

      function confirmGoal() {
        if (root.isFocus && !root.goalLocked && root.service) {
          root.service.confirmGoal(goalInput.text)
        }
      }

      function enterGoalInput() {
        if (root.settingsOpen || !root.isFocus) return
        if (root.goalLocked) {
          editingLockedGoal = true
          goalInput.text = root.goal
        }
        goalInput.forceActiveFocus()
        goalInput.cursorPosition = goalInput.text.length
      }

      function cancelLockedGoalEdit() {
        if (!editingLockedGoal) return
        var hadFocus = goalInput.activeFocus
        editingLockedGoal = false
        goalInput.text = root.goal
        if (hadFocus) keyCatcher.forceActiveFocus()
      }

      function confirmGoalInput() {
        if (editingLockedGoal) {
          editingLockedGoal = false
          if (root.service) root.service.replaceGoal(goalInput.text)
        } else {
          confirmGoal()
        }
        goalInput.text = root.goal
        keyCatcher.forceActiveFocus()
      }

      function toggleTimerFromPanel(deferCloseOnSpaceRelease) {
        if (!root.service || root.focusCloseAnimating) return
        var startingFocusFromIdle = root.isFocus && root.isIdle
        if (editingLockedGoal) {
          editingLockedGoal = false
          root.service.replaceGoal(goalInput.text)
          goalInput.text = root.goal
        } else {
          commitGoal()
        }
        root.service.toggleTimer()
        if (startingFocusFromIdle) {
          keyCatcher.forceActiveFocus()
          if (deferCloseOnSpaceRelease) {
            keyCatcher.pendingCloseOnSpaceRelease = true
          }
          root.beginFocusClose(!!deferCloseOnSpaceRelease)
        }
      }

      function skipOrCompleteFromPanel() {
        if (!root.service || root.focusCloseAnimating) return
        if (root.canCompleteFocus) {
          if (editingLockedGoal) {
            editingLockedGoal = false
            root.service.replaceGoal(goalInput.text)
          } else {
            commitGoal()
          }
        } else {
          editingLockedGoal = false
        }
        root.service.skip()
        goalInput.text = root.goal
      }

      function openSettings() {
        if (root.focusCloseAnimating) return
        if (editingLockedGoal) cancelLockedGoalEdit()
        else commitGoal()
        keyCatcher.forceActiveFocus()
        root.settingsOpen = true
      }

      function collectNumberFieldPatch(numberField, key, patch) {
        if (!numberField || !numberField.field) return
        var spin = numberField.field
        var input = spin.contentItem
        if (!input || typeof input.text !== "string") return
        var trimmed = input.text.trim()
        if (trimmed !== "") {
          var parsed = Number(trimmed)
          if (Number.isFinite(parsed)) {
            var clamped = Math.max(numberField.from, Math.min(numberField.to, Math.round(parsed)))
            if (clamped !== root.effectiveSettings[key]) {
              patch[key] = clamped
            }
          }
        }
      }

      function restoreNumberFieldBinding(numberField) {
        if (!numberField || !numberField.field) return
        var spin = numberField.field
        var input = spin.contentItem
        if (!input || input.activeFocus) return
        input.text = Qt.binding(function() { return spin.displayText })
      }

      function restoreEmptyNumberField(numberField, key) {
        if (!numberField || !numberField.field) return
        var spin = numberField.field
        var input = spin.contentItem
        if (input && typeof input.text === "string" && input.text.trim() === "") {
          input.text = spin.textFromValue(root.effectiveSettings[key], spin.locale)
        }
      }

      function commitSettingsInputs() {
        // Guard against empty text before blurring so QQC.SpinBox doesn't coerce "" to `from` (1).
        restoreEmptyNumberField(focusMinutesField, "focusMinutes")
        restoreEmptyNumberField(shortBreakField, "shortBreakMinutes")
        restoreEmptyNumberField(longBreakField, "longBreakMinutes")
        restoreEmptyNumberField(roundsField, "roundsBeforeLongBreak")
        // Button clicks do not steal focus from editable SpinBox / TextField inputs,
        // so move focus back to keyCatcher before hiding settingsView and also flush
        // any still-uncommitted field text synchronously.
        keyCatcher.forceActiveFocus()
        var patch = {}
        collectNumberFieldPatch(focusMinutesField, "focusMinutes", patch)
        collectNumberFieldPatch(shortBreakField, "shortBreakMinutes", patch)
        collectNumberFieldPatch(longBreakField, "longBreakMinutes", patch)
        collectNumberFieldPatch(roundsField, "roundsBeforeLongBreak", patch)
        if (customSoundInput.text !== root.effectiveSettings.customSoundPath) {
          patch.customSoundPath = customSoundInput.text
        }
        if (Object.keys(patch).length > 0) {
          root.persistSettings(patch)
        }
        restoreNumberFieldBinding(focusMinutesField)
        restoreNumberFieldBinding(shortBreakField)
        restoreNumberFieldBinding(longBreakField)
        restoreNumberFieldBinding(roundsField)
      }

      function closeSettings() {
        if (root.settingsOpen) {
          commitSettingsInputs()
          root.settingsOpen = false
        } else {
          keyCatcher.forceActiveFocus()
        }
      }

      Connections {
        target: root
        function onGoalChanged() {
          if (!goalInput.activeFocus && !keyCatcher.editingLockedGoal && goalInput.text !== root.goal) {
            goalInput.text = root.goal
          }
        }
        function onGoalLockedChanged() {
          if (!root.goalLocked) {
            keyCatcher.editingLockedGoal = false
          }
          if (root.goalLocked && !keyCatcher.editingLockedGoal && goalInput.activeFocus) {
            keyCatcher.forceActiveFocus()
          } else if (!root.goalLocked && !goalInput.activeFocus && goalInput.text !== root.goal) {
            goalInput.text = root.goal
          }
        }
        function onIsFocusChanged() {
          if (!root.isFocus) {
            keyCatcher.editingLockedGoal = false
            if (goalInput.activeFocus) keyCatcher.forceActiveFocus()
          }
        }
        function onStatsExpandedChanged() {
          if (!root.statsExpanded) todayRecordsFlick.resetScroll()
        }
        function onStatsTabChanged() {
          todayRecordsFlick.resetScroll()
        }
      }

      Column {
        id: mainColumn
        width: parent.width
        spacing: Style.space(10)

        // --- Header: Title + Quick Tools ---
        Row {
          id: headerRow
          width: parent.width
          spacing: Style.space(6)

          Row {
            id: headerTitle
            spacing: Style.space(6)
            anchors.verticalCenter: parent.verticalCenter

            Text {
              textFormat: Text.PlainText
              anchors.verticalCenter: parent.verticalCenter
              text: root.settingsOpen ? "󰒓" : root.barGlyph
              color: !root.settingsOpen && root.isFocus && root.isRunning ? Commons.Color.accent : root.panelForeground
              font.family: root.uiFont
              font.pixelSize: Style.font.icon
              renderType: Text.NativeRendering
            }

            Text {
              textFormat: Text.PlainText
              anchors.verticalCenter: parent.verticalCenter
              text: root.settingsOpen ? "插件设置" : "番茄钟"
              color: root.panelForeground
              font.family: root.uiFont
              font.pixelSize: Style.font.subtitle
              font.bold: true
              renderType: Text.NativeRendering
            }
          }

          Item {
            width: Math.max(0, headerRow.width - headerTitle.implicitWidth - headerActions.implicitWidth - Style.space(12))
            height: 1
          }

          Row {
            id: headerActions
            spacing: Style.space(4)
            anchors.verticalCenter: parent.verticalCenter

            Button {
              iconText: root.effectiveSettings.soundEnabled ? "󰕾" : "󰖁"
              tooltipText: root.effectiveSettings.soundEnabled ? "提示音已开，静音 (M)" : "已静音，开启提示音 (M)"
              foreground: root.effectiveSettings.soundEnabled ? root.panelForeground : root.dimForeground
              fontFamily: root.uiFont
              iconSize: Style.font.icon
              horizontalPadding: Style.space(6)
              verticalPadding: Style.space(4)
              onClicked: {
                if (root.focusCloseAnimating) return
                root.persistSettings({ soundEnabled: !root.effectiveSettings.soundEnabled })
              }
            }

            Button {
              iconText: "󰒓"
              tooltipText: root.settingsOpen ? "返回计时 (, / Esc)" : "插件设置 (,)"
              foreground: root.panelForeground
              fontFamily: root.uiFont
              iconSize: Style.font.icon
              horizontalPadding: Style.space(6)
              verticalPadding: Style.space(4)
              selected: root.settingsOpen
              onClicked: {
                if (root.focusCloseAnimating) return
                root.settingsOpen ? keyCatcher.closeSettings() : keyCatcher.openSettings()
              }
            }
          }
        }

        // ============================================================
        // MAIN TIMER VIEW
        // ============================================================
        Column {
          id: timerView
          visible: !root.settingsOpen
          width: parent.width
          spacing: Style.space(10)

          // --- Optional 1-Line Focus Goal (Editable Input -> Locked Pill on Enter; Focus Only) ---
          Item {
            id: goalArea
            visible: root.isFocus
            width: parent.width
            height: Math.max(goalInput.implicitHeight, goalCapsule.implicitHeight)

            TextField {
              id: goalInput
              visible: keyCatcher.showingGoalInput
              enabled: keyCatcher.showingGoalInput
              width: parent.width
              anchors.verticalCenter: parent.verticalCenter
              foreground: root.panelForeground
              accent: Commons.Color.accent
              font.family: root.uiFont
              font.pixelSize: Style.font.body
              verticalPadding: Style.space(6)
              rightPadding: clearGoalBtn.visible ? Style.space(30) : Style.spacing.controlPaddingX
              placeholderText: "这次想专注做什么？（可选）"
              maximumLength: Model.MAX_GOAL_LENGTH
              Component.onCompleted: text = root.goal
              onActiveFocusChanged: {
                if (activeFocus && keyCatcher.pendingCursorToEnd) {
                  keyCatcher.pendingCursorToEnd = false
                  cursorPosition = text.length
                }
              }
              onEditingFinished: keyCatcher.commitGoal()
              onAccepted: keyCatcher.confirmGoalInput()
              Keys.onReturnPressed: function(event) {
                if (goalInput.preeditText !== "") {
                  event.accepted = false
                  return
                }
                event.accepted = true
                keyCatcher.confirmGoalInput()
              }
              Keys.onEnterPressed: function(event) {
                if (goalInput.preeditText !== "") {
                  event.accepted = false
                  return
                }
                event.accepted = true
                keyCatcher.confirmGoalInput()
              }
              Keys.onSpacePressed: function(event) {
                if (event.modifiers === Qt.NoModifier
                    && root.isFocus && root.isIdle
                    && goalInput.text === "" && goalInput.preeditText === "") {
                  event.accepted = true
                  if (event.isAutoRepeat) return
                  if (root.focusCloseAnimating) return
                  if (keyCatcher.editingLockedGoal) {
                    keyCatcher.editingLockedGoal = false
                    if (root.service) root.service.replaceGoal("")
                  }
                  keyCatcher.forceActiveFocus()
                  if (root.service) root.service.start()
                  keyCatcher.pendingCloseOnSpaceRelease = true
                  root.beginFocusClose(true)
                } else {
                  event.accepted = false
                }
              }
              Keys.onEscapePressed: function(event) {
                event.accepted = true
                if (keyCatcher.editingLockedGoal) {
                  keyCatcher.cancelLockedGoalEdit()
                } else {
                  keyCatcher.commitGoal()
                  keyCatcher.forceActiveFocus()
                }
              }
            }

            Button {
              id: clearGoalBtn
              visible: keyCatcher.showingGoalInput && goalInput.text !== ""
              anchors.right: parent.right
              anchors.rightMargin: Style.space(3)
              anchors.verticalCenter: parent.verticalCenter
              iconText: "󰅖"
              tooltipText: "清空专注目标"
              foreground: root.dimForeground
              fontFamily: root.uiFont
              iconSize: Style.font.iconSmall
              horizontalPadding: Style.space(5)
              verticalPadding: Style.space(3)
              onClicked: {
                goalInput.text = ""
                if (keyCatcher.editingLockedGoal) {
                  goalInput.forceActiveFocus()
                } else {
                  if (root.service) root.service.setGoal("")
                  keyCatcher.forceActiveFocus()
                }
              }
            }

            TextMetrics {
              id: goalCapsuleMetrics
              font.family: root.uiFont
              font.pixelSize: Style.font.body
              font.weight: Font.Medium
              text: root.goal
            }

            Rectangle {
              id: goalCapsule
              visible: root.isFocus && root.goalLocked && !keyCatcher.editingLockedGoal
              anchors.horizontalCenter: parent.horizontalCenter
              anchors.verticalCenter: parent.verticalCenter
              readonly property real horizontalPad: Style.space(12)
              readonly property real verticalPad: Style.space(5)
              readonly property real dotSize: Style.space(6)
              readonly property real contentSpacing: Style.space(7)
              readonly property real measuredTextWidth: Math.ceil(Math.max(goalCapsuleMetrics.advanceWidth, goalCapsuleMetrics.boundingRect.width)) + Style.space(2)
              implicitWidth: Math.min(parent.width, measuredTextWidth + dotSize + contentSpacing + horizontalPad * 2)
              implicitHeight: Math.max(Style.space(28), Math.ceil(goalCapsuleText.implicitHeight) + verticalPad * 2)
              width: implicitWidth
              height: implicitHeight
              radius: height / 2
              antialiasing: true
              color: Qt.rgba(Commons.Color.accent.r, Commons.Color.accent.g, Commons.Color.accent.b, 0.14)
              border.width: 1
              border.color: Qt.rgba(Commons.Color.accent.r, Commons.Color.accent.g, Commons.Color.accent.b, 0.42)

              Rectangle {
                id: goalCapsuleDot
                width: goalCapsule.dotSize
                height: goalCapsule.dotSize
                radius: width / 2
                color: Commons.Color.accent
                anchors.left: parent.left
                anchors.leftMargin: goalCapsule.horizontalPad
                anchors.verticalCenter: parent.verticalCenter
              }

              Text {
                id: goalCapsuleText
                textFormat: Text.PlainText
                text: root.goal
                elide: Text.ElideRight
                color: root.panelForeground
                font.family: root.uiFont
                font.pixelSize: Style.font.body
                font.weight: Font.Medium
                renderType: Text.NativeRendering
                anchors.left: goalCapsuleDot.right
                anchors.leftMargin: goalCapsule.contentSpacing
                anchors.right: parent.right
                anchors.rightMargin: goalCapsule.horizontalPad
                anchors.verticalCenter: parent.verticalCenter
              }
            }
          }

          // --- Hero Countdown Card (Big Monospace + Thin Linear Progress Bar + Cycle Dots) ---
          BorderSurface {
            id: heroCard
            width: parent.width
            implicitHeight: heroInner.implicitHeight + Style.space(28)
            radius: Style.cornerRadius
            color: Style.normalFillFor(root.panelForeground, Commons.Color.accent)
            borderSpec: Border.controlSpec(root.isRunning && root.isFocus ? "hover-cursor" : "normal", root.panelForeground, Commons.Color.accent)

            Column {
              id: heroInner
              anchors.left: parent.left
              anchors.right: parent.right
              anchors.verticalCenter: parent.verticalCenter
              anchors.leftMargin: Style.space(16)
              anchors.rightMargin: Style.space(16)
              spacing: Style.space(10)

              // Status + Round Dots
              Item {
                width: parent.width
                height: Math.max(statusLabelText.implicitHeight, dotsRow.implicitHeight)

                Text {
                  id: statusLabelText
                  textFormat: Text.PlainText
                  anchors.left: parent.left
                  anchors.verticalCenter: parent.verticalCenter
                  text: root.statusText
                  color: root.isRunning && root.isFocus ? Commons.Color.accent : root.dimForeground
                  font.family: root.uiFont
                  font.pixelSize: Style.font.bodySmall
                  font.bold: true
                }

                Row {
                  id: dotsRow
                  anchors.right: parent.right
                  anchors.verticalCenter: parent.verticalCenter
                  spacing: Style.space(5)

                  Repeater {
                    model: root.effectiveSettings.roundsBeforeLongBreak

                    Rectangle {
                      required property int index
                      readonly property bool filled: index < root.completedInCycle
                      readonly property bool currentRound: root.isFocus && index === root.completedInCycle && root.completedInCycle < root.effectiveSettings.roundsBeforeLongBreak

                      width: Style.space(7)
                      height: Style.space(7)
                      radius: width / 2
                      color: filled
                        ? Commons.Color.accent
                        : (currentRound && root.isRunning
                            ? Qt.rgba(Commons.Color.accent.r, Commons.Color.accent.g, Commons.Color.accent.b, 0.45)
                            : Qt.rgba(root.panelForeground.r, root.panelForeground.g, root.panelForeground.b, 0.22))
                      border.width: currentRound ? 1 : 0
                      border.color: Commons.Color.accent

                      Behavior on color { ColorAnimation { duration: Style.duration(160) } }
                    }
                  }
                }
              }

              // Giant Monospace Countdown
              Text {
                id: heroTimeText
                textFormat: Text.PlainText
                anchors.horizontalCenter: parent.horizontalCenter
                text: root.formattedTime
                color: root.isRunning && root.isFocus ? Commons.Color.accent : root.panelForeground
                opacity: root.isPaused ? 0.55 : 1.0
                font.family: root.uiFont
                font.pixelSize: Style.fontPx(3.5)
                font.bold: true
                renderType: Text.NativeRendering

                Behavior on opacity { NumberAnimation { duration: Style.duration(140); easing.type: Easing.OutCubic } }
                Behavior on color { ColorAnimation { duration: Style.duration(160) } }
              }

              // Thin Linear Progress Bar
              Rectangle {
                id: progressTrack
                width: parent.width
                height: Style.space(3)
                radius: Math.min(Style.space(2), Style.cornerRadius)
                color: Qt.rgba(root.panelForeground.r, root.panelForeground.g, root.panelForeground.b, 0.14)
                clip: true

                Rectangle {
                  height: parent.height
                  width: Math.round(parent.width * root.progressFraction)
                  radius: parent.radius
                  color: root.isFocus ? Commons.Color.accent : Qt.darker(root.panelForeground, 1.15)

                  Behavior on width {
                    NumberAnimation {
                      duration: Style.duration(180)
                      easing.type: Easing.Bezier
                      easing.bezierCurve: Style.easeOut
                    }
                  }
                }
              }
            }
          }

          // --- Primary Controls ---
          Row {
            id: controlsRow
            width: parent.width
            spacing: Style.space(6)
            readonly property int availableWidth: Math.max(0, Math.round(width - spacing * 2))
            readonly property int minSecondaryWidth: Math.ceil(Math.max(skipBtn.implicitWidth, resetBtn.implicitWidth))
            readonly property int desiredSecondaryWidth: Math.floor(availableWidth * 0.22)
            readonly property int maxSecondaryWidth: Math.floor(Math.max(0, availableWidth - Math.ceil(primaryActionBtn.implicitWidth)) / 2)
            readonly property int secondaryWidth: Math.min(maxSecondaryWidth, Math.max(minSecondaryWidth, desiredSecondaryWidth))
            readonly property int primaryWidth: Math.max(0, availableWidth - secondaryWidth * 2)

            Button {
              id: primaryActionBtn
              width: controlsRow.primaryWidth
              text: root.isRunning ? "暂停" : (root.isPaused ? "继续" : ("开始" + Model.phaseLabel(root.phase)))
              iconText: root.isRunning ? "󰏤" : "󰐊"
              foreground: root.panelForeground
              accent: Commons.Color.accent
              fontFamily: root.uiFont
              fontSize: Style.font.subtitle
              iconSize: Style.font.icon
              verticalPadding: Style.space(8)
              selected: true
              bordered: true
              onClicked: keyCatcher.toggleTimerFromPanel()
            }

            Button {
              id: skipBtn
              width: controlsRow.secondaryWidth
              height: primaryActionBtn.height
              text: "结束"
              iconText: root.canCompleteFocus ? "󰄬" : "󰒭"
              tooltipText: root.canCompleteFocus ? "提前结束本轮专注 (S)（满 1 分钟计入）" : "结束当前阶段 (S)"
              foreground: root.panelForeground
              fontFamily: root.uiFont
              fontSize: Style.font.bodySmall
              iconSize: Style.font.iconSmall
              horizontalPadding: Style.space(6)
              verticalPadding: Style.space(7)
              bordered: true
              onClicked: {
                if (root.focusCloseAnimating) return
                keyCatcher.forceActiveFocus()
                keyCatcher.skipOrCompleteFromPanel()
              }
            }

            Button {
              id: resetBtn
              width: controlsRow.secondaryWidth
              height: primaryActionBtn.height
              text: "重置"
              iconText: "󰑐"
              tooltipText: "重置当前计时 (R)"
              foreground: root.panelForeground
              fontFamily: root.uiFont
              fontSize: Style.font.bodySmall
              iconSize: Style.font.iconSmall
              horizontalPadding: Style.space(6)
              verticalPadding: Style.space(7)
              bordered: true
              onClicked: {
                if (root.focusCloseAnimating) return
                keyCatcher.editingLockedGoal = false
                keyCatcher.forceActiveFocus()
                if (root.service) root.service.reset()
                goalInput.text = root.goal
              }
            }
          }

          PanelSeparator { foreground: root.panelForeground }

          // --- Today Summary + Collapsible History ---
          Item {
            width: parent.width
            height: Math.max(todaySummaryText.implicitHeight, statsToggleBtn.implicitHeight)

            Text {
              id: todaySummaryText
              textFormat: Text.PlainText
              anchors.left: parent.left
              anchors.verticalCenter: parent.verticalCenter
              text: "今日 " + root.todayCount + " 个番茄 · " + root.todayMinutes + " 分钟"
              color: root.panelForeground
              font.family: root.uiFont
              font.pixelSize: Style.font.body
              font.bold: true
            }

            Button {
              id: statsToggleBtn
              anchors.right: parent.right
              anchors.verticalCenter: parent.verticalCenter
              text: root.statsExpanded ? "收起 ▴" : "记录 / 近7天 ▾"
              tooltipText: root.statsExpanded ? "收起记录 (Tab)" : "展开记录 / 近 7 天 (Tab)"
              foreground: root.dimForeground
              fontFamily: root.uiFont
              fontSize: Style.font.caption
              horizontalPadding: Style.space(7)
              verticalPadding: Style.space(3)
              onClicked: {
                if (root.focusCloseAnimating) return
                root.statsExpanded = !root.statsExpanded
              }
            }
          }

          // --- Collapsible History Area ---
          Column {
            id: statsDrawer
            visible: root.statsExpanded
            width: parent.width
            spacing: Style.space(8)

            Row {
              spacing: Style.space(4)

              Button {
                text: "今日记录"
                tooltipText: "今日记录 (h / ←，j / k 或 ↑ / ↓ 滚动)"
                foreground: root.panelForeground
                fontFamily: root.uiFont
                fontSize: Style.font.caption
                horizontalPadding: Style.space(8)
                verticalPadding: Style.space(3)
                selected: root.statsTab === "today"
                onClicked: root.statsTab = "today"
              }

              Button {
                text: "近 7 天"
                tooltipText: "近 7 天 (l / →)"
                foreground: root.panelForeground
                fontFamily: root.uiFont
                fontSize: Style.font.caption
                horizontalPadding: Style.space(8)
                verticalPadding: Style.space(3)
                selected: root.statsTab === "week"
                onClicked: root.statsTab = "week"
              }
            }

            // Today's Records List
            Item {
              visible: root.statsTab === "today"
              width: parent.width
              implicitHeight: root.todayRecords.length === 0
                ? emptyTodayText.implicitHeight + Style.space(8)
                : Math.min(Style.space(144), todayListCol.implicitHeight)

              Text {
                id: emptyTodayText
                visible: root.todayRecords.length === 0
                anchors.centerIn: parent
                textFormat: Text.PlainText
                text: "今天还没有完成的番茄，按 Space 开始第一轮"
                color: root.dimForeground
                font.family: root.uiFont
                font.pixelSize: Style.font.caption
              }

              Flickable {
                id: todayRecordsFlick
                objectName: "todayRecordsFlick"
                visible: root.todayRecords.length > 0
                anchors.fill: parent
                clip: true
                contentWidth: width
                contentHeight: todayListCol.implicitHeight
                boundsBehavior: Flickable.StopAtBounds

                readonly property real maxScroll: Math.max(0, contentHeight - height)
                readonly property bool canScroll: maxScroll > 0.5
                readonly property real halfPageStep: Math.max(Style.space(24), Math.round(height * 0.5))
                property real scrollTargetY: 0

                function resetScroll() {
                  todayScrollAnim.stop()
                  scrollTargetY = 0
                  contentY = 0
                }

                function clampScroll() {
                  var clampedTarget = Math.max(0, Math.min(maxScroll, scrollTargetY))
                  scrollTargetY = clampedTarget
                  if (todayScrollAnim.running) {
                    if (todayScrollAnim.to !== clampedTarget) {
                      todayScrollAnim.stop()
                      var dur = Style.duration(140)
                      if (dur > 0) {
                        todayScrollAnim.from = contentY
                        todayScrollAnim.to = clampedTarget
                        todayScrollAnim.duration = dur
                        todayScrollAnim.start()
                      } else {
                        contentY = clampedTarget
                      }
                    }
                  } else {
                    var clampedY = Math.max(0, Math.min(maxScroll, contentY))
                    if (contentY !== clampedY) contentY = clampedY
                    scrollTargetY = contentY
                  }
                }

                function scrollByStep(direction) {
                  if (direction === 0 || !canScroll) return
                  var baseY = todayScrollAnim.running ? scrollTargetY : contentY
                  var nextY = Math.max(0, Math.min(maxScroll, baseY + direction * halfPageStep))
                  if (Math.abs(nextY - scrollTargetY) < 0.5 && Math.abs(nextY - contentY) < 0.5) return
                  scrollTargetY = nextY
                  var dur = Style.duration(140)
                  todayScrollAnim.stop()
                  if (dur > 0) {
                    todayScrollAnim.from = contentY
                    todayScrollAnim.to = nextY
                    todayScrollAnim.duration = dur
                    todayScrollAnim.start()
                  } else {
                    contentY = nextY
                  }
                }

                onHeightChanged: clampScroll()
                onContentHeightChanged: clampScroll()
                onMovementStarted: {
                  todayScrollAnim.stop()
                  scrollTargetY = contentY
                }

                NumberAnimation {
                  id: todayScrollAnim
                  target: todayRecordsFlick
                  property: "contentY"
                  duration: Style.duration(140)
                  easing.type: Easing.OutCubic
                }

                WheelHandler {
                  acceptedDevices: PointerDevice.Mouse | PointerDevice.TouchPad
                  target: null
                  onWheel: function(event) {
                    if (!todayRecordsFlick.canScroll) {
                      event.accepted = false
                      return
                    }
                    var delta = event.pixelDelta.y !== 0
                      ? event.pixelDelta.y * Style.touchpadScrollFactor
                      : (event.angleDelta.y / 120) * Style.space(40)
                    if (delta === 0) {
                      event.accepted = false
                      return
                    }
                    todayScrollAnim.stop()
                    var nextY = Math.max(0, Math.min(todayRecordsFlick.maxScroll, todayRecordsFlick.contentY - delta))
                    todayRecordsFlick.contentY = nextY
                    todayRecordsFlick.scrollTargetY = nextY
                    event.accepted = true
                  }
                }

                Column {
                  id: todayListCol
                  width: todayRecordsFlick.width - (todayRecordsFlick.canScroll ? Style.space(7) : 0)
                  spacing: Style.space(4)

                  Repeater {
                    model: root.todayRecords

                    BorderSurface {
                      required property var modelData
                      width: todayListCol.width
                      implicitHeight: recordRow.implicitHeight + Style.space(8)
                      radius: Math.min(Style.space(4), Style.cornerRadius)
                      color: Style.normalFillFor(root.panelForeground, Commons.Color.accent)
                      borderSpec: Border.controlSpec("normal", root.panelForeground, Commons.Color.accent)

                      Item {
                        id: recordRow
                        anchors.left: parent.left
                        anchors.right: parent.right
                        anchors.verticalCenter: parent.verticalCenter
                        anchors.leftMargin: Style.space(8)
                        anchors.rightMargin: Style.space(8)
                        implicitHeight: Math.max(recTime.implicitHeight, recGoal.implicitHeight)

                        Text {
                          id: recTime
                          textFormat: Text.PlainText
                          anchors.left: parent.left
                          anchors.verticalCenter: parent.verticalCenter
                          text: Model.formatClockTime(modelData.completedAtMs)
                          color: Commons.Color.accent
                          font.family: root.uiFont
                          font.pixelSize: Style.font.caption
                          font.bold: true
                        }

                        Text {
                          id: recGoal
                          textFormat: Text.PlainText
                          anchors.left: recTime.right
                          anchors.leftMargin: Style.space(8)
                          anchors.right: recMins.left
                          anchors.rightMargin: Style.space(8)
                          anchors.verticalCenter: parent.verticalCenter
                          text: modelData.goal ? modelData.goal : "专注番茄"
                          color: modelData.goal ? root.panelForeground : root.dimForeground
                          font.family: root.uiFont
                          font.pixelSize: Style.font.bodySmall
                          elide: Text.ElideRight
                        }

                        Text {
                          id: recMins
                          textFormat: Text.PlainText
                          anchors.right: parent.right
                          anchors.verticalCenter: parent.verticalCenter
                          text: modelData.minutes + "分钟"
                          color: root.dimForeground
                          font.family: root.uiFont
                          font.pixelSize: Style.font.caption
                        }
                      }
                    }
                  }
                }
              }

              Rectangle {
                id: todayRecordsScrollBar
                objectName: "todayRecordsScrollBar"
                visible: root.todayRecords.length > 0 && todayRecordsFlick.canScroll
                anchors.right: parent.right
                anchors.top: parent.top
                anchors.bottom: parent.bottom
                width: Style.space(3)
                radius: width / 2
                color: Qt.rgba(root.panelForeground.r, root.panelForeground.g, root.panelForeground.b, 0.08)

                Rectangle {
                  id: todayRecordsScrollThumb
                  objectName: "todayRecordsScrollThumb"
                  width: parent.width
                  radius: width / 2
                  readonly property real visibleRatio: todayRecordsFlick.contentHeight > 0
                    ? Math.min(1, todayRecordsFlick.height / todayRecordsFlick.contentHeight)
                    : 1
                  height: Math.max(Style.space(18), Math.round(parent.height * visibleRatio))
                  readonly property real progress: todayRecordsFlick.maxScroll > 0
                    ? Math.max(0, Math.min(1, todayRecordsFlick.contentY / todayRecordsFlick.maxScroll))
                    : 0
                  y: Math.round((parent.height - height) * progress)
                  color: Qt.rgba(root.panelForeground.r, root.panelForeground.g, root.panelForeground.b, 0.35)
                }
              }
            }

            // Last 7 Days Summary
            Column {
              id: weekStatsCol
              visible: root.statsTab === "week"
              width: parent.width
              spacing: Style.space(5)

              readonly property int maxWeekCount: {
                var m = 1
                for (var i = 0; i < root.recentDays.length; i++) {
                  if (root.recentDays[i].count > m) m = root.recentDays[i].count
                }
                return m
              }

              Repeater {
                model: root.recentDays

                Item {
                  required property var modelData
                  width: parent.width
                  height: Style.space(18)

                  Text {
                    id: dayLabel
                    textFormat: Text.PlainText
                    width: Style.space(44)
                    anchors.left: parent.left
                    anchors.verticalCenter: parent.verticalCenter
                    text: modelData.label
                    color: modelData.isToday ? root.panelForeground : root.dimForeground
                    font.family: root.uiFont
                    font.pixelSize: Style.font.caption
                    font.bold: modelData.isToday
                  }

                  Rectangle {
                    id: dayBarTrack
                    anchors.left: dayLabel.right
                    anchors.leftMargin: Style.space(6)
                    anchors.right: dayVal.left
                    anchors.rightMargin: Style.space(8)
                    anchors.verticalCenter: parent.verticalCenter
                    height: Style.space(5)
                    radius: Math.min(Style.space(2), Style.cornerRadius)
                    color: Qt.rgba(root.panelForeground.r, root.panelForeground.g, root.panelForeground.b, 0.1)

                    Rectangle {
                      height: parent.height
                      width: modelData.count > 0
                        ? Math.max(Style.space(4), Math.round(parent.width * (modelData.count / weekStatsCol.maxWeekCount)))
                        : 0
                      radius: parent.radius
                      color: modelData.isToday ? Commons.Color.accent : Qt.rgba(Commons.Color.accent.r, Commons.Color.accent.g, Commons.Color.accent.b, 0.6)
                    }
                  }

                  Text {
                    id: dayVal
                    textFormat: Text.PlainText
                    width: Style.space(86)
                    horizontalAlignment: Text.AlignRight
                    anchors.right: parent.right
                    anchors.verticalCenter: parent.verticalCenter
                    text: modelData.count > 0 ? (modelData.count + " 个 · " + modelData.minutes + "分") : "—"
                    color: modelData.count > 0 ? root.panelForeground : root.dimForeground
                    font.family: root.uiFont
                    font.pixelSize: Style.font.caption
                  }
                }
              }
            }
          }

          // Subtle Keyboard Hint Footer
          Text {
            textFormat: Text.PlainText
            width: parent.width
            horizontalAlignment: Text.AlignHCenter
            elide: Text.ElideRight
            text: {
              if (keyCatcher.showingGoalInput && goalInput.activeFocus) {
                if (keyCatcher.editingLockedGoal) return "Enter 确认修改 · Esc 取消"
                if (root.isIdle) return "Enter 锁定目标 · Space 直接开始 · Esc 返回"
                return "Enter 锁定目标 · Esc 返回"
              }
              return root.isFocus
                ? "Space 启停 · i 目标 · S 结束 · R 重置 · Esc 关闭"
                : "Space 启停 · S 结束 · R 重置 · Esc 关闭"
            }
            color: Qt.darker(root.panelForeground, 1.8)
            font.family: root.uiFont
            font.pixelSize: Style.font.caption
          }
        }

        // ============================================================
        // INLINE SETTINGS VIEW
        // ============================================================
        Column {
          id: settingsView
          visible: root.settingsOpen
          width: parent.width
          spacing: Style.space(10)

          PanelSectionHeader {
            text: "时长与循环（运行中修改将在下一轮生效）"
            foreground: root.panelForeground
            fontFamily: root.uiFont
          }

          Grid {
            columns: 2
            columnSpacing: Style.space(12)
            rowSpacing: Style.space(8)
            width: parent.width

            readonly property real colWidth: Math.floor((width - columnSpacing) / 2)

            NumberField {
              id: focusMinutesField
              label: "专注（分钟）"
              fieldWidth: parent.colWidth
              foreground: root.panelForeground
              accent: Commons.Color.accent
              fontFamily: root.uiFont
              from: 1
              to: 180
              value: root.effectiveSettings.focusMinutes
              onModified: function(v) { root.persistSettings({ focusMinutes: v }) }
            }

            NumberField {
              id: shortBreakField
              label: "小憩（分钟）"
              fieldWidth: parent.colWidth
              foreground: root.panelForeground
              accent: Commons.Color.accent
              fontFamily: root.uiFont
              from: 1
              to: 60
              value: root.effectiveSettings.shortBreakMinutes
              onModified: function(v) { root.persistSettings({ shortBreakMinutes: v }) }
            }

            NumberField {
              id: longBreakField
              label: "休整（分钟）"
              fieldWidth: parent.colWidth
              foreground: root.panelForeground
              accent: Commons.Color.accent
              fontFamily: root.uiFont
              from: 1
              to: 90
              value: root.effectiveSettings.longBreakMinutes
              onModified: function(v) { root.persistSettings({ longBreakMinutes: v }) }
            }

            NumberField {
              id: roundsField
              label: "休整间隔（轮）"
              fieldWidth: parent.colWidth
              foreground: root.panelForeground
              accent: Commons.Color.accent
              fontFamily: root.uiFont
              from: 2
              to: 12
              value: root.effectiveSettings.roundsBeforeLongBreak
              onModified: function(v) { root.persistSettings({ roundsBeforeLongBreak: v }) }
            }
          }

          PanelSeparator { foreground: root.panelForeground }

          PanelSectionHeader {
            text: "自动衔接与提醒"
            foreground: root.panelForeground
            fontFamily: root.uiFont
          }

          Toggle {
            width: parent.width
            label: "自动开始休息"
            description: "专注结束时自动进入小憩或休整"
            foreground: root.panelForeground
            accent: Commons.Color.accent
            fontFamily: root.uiFont
            titleSize: Style.font.body
            checked: root.effectiveSettings.autoStartBreak
            onClicked: root.persistSettings({ autoStartBreak: !root.effectiveSettings.autoStartBreak })
          }

          Toggle {
            width: parent.width
            label: "自动开始下一轮专注"
            description: "休息结束后自动开始新番茄"
            foreground: root.panelForeground
            accent: Commons.Color.accent
            fontFamily: root.uiFont
            titleSize: Style.font.body
            checked: root.effectiveSettings.autoStartFocus
            onClicked: root.persistSettings({ autoStartFocus: !root.effectiveSettings.autoStartFocus })
          }

          Toggle {
            width: parent.width
            label: "到点播放提示音"
            description: "阶段结束时通过系统音频柔和提示"
            foreground: root.panelForeground
            accent: Commons.Color.accent
            fontFamily: root.uiFont
            titleSize: Style.font.body
            checked: root.effectiveSettings.soundEnabled
            onClicked: root.persistSettings({ soundEnabled: !root.effectiveSettings.soundEnabled })
          }

          Row {
            visible: root.effectiveSettings.soundEnabled
            width: parent.width
            spacing: Style.space(6)

            TextField {
              id: customSoundInput
              width: parent.width - testSoundBtn.implicitWidth - Style.space(6)
              foreground: root.panelForeground
              accent: Commons.Color.accent
              font.family: root.uiFont
              font.pixelSize: Style.font.bodySmall
              verticalPadding: Style.space(5)
              placeholderText: "自定义提示音路径（留空用系统默认）"
              Component.onCompleted: text = root.effectiveSettings.customSoundPath
              onEditingFinished: root.persistSettings({ customSoundPath: text })
              Keys.onEscapePressed: keyCatcher.forceActiveFocus()

              Connections {
                target: root
                function onEffectiveSettingsChanged() {
                  if (!customSoundInput.activeFocus && customSoundInput.text !== root.effectiveSettings.customSoundPath) {
                    customSoundInput.text = root.effectiveSettings.customSoundPath
                  }
                }
              }
            }

            Button {
              id: testSoundBtn
              text: "试听"
              foreground: root.panelForeground
              fontFamily: root.uiFont
              fontSize: Style.font.bodySmall
              horizontalPadding: Style.space(10)
              verticalPadding: Style.space(5)
              bordered: true
              onClicked: {
                root.persistSettings({ customSoundPath: customSoundInput.text })
                if (root.service) root.service.playSound()
              }
            }
          }

          Button {
            width: parent.width
            text: "完成设置"
            foreground: root.panelForeground
            accent: Commons.Color.accent
            fontFamily: root.uiFont
            fontSize: Style.font.body
            verticalPadding: Style.space(6)
            selected: true
            bordered: true
            onClicked: keyCatcher.closeSettings()
          }
        }
      }
    }
  }
}
