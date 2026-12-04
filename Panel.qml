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
  readonly property bool showBarTime: !isIdle && !button.vertical
  // Tell Omarchy's Bar.qml how wide the painted [icon + countdown] block is
  // when running/paused, so the open-panel underline spans the whole block
  // instead of falling back to 55% of the padded slot width.
  readonly property real openPanelIndicatorWidth: showBarTime ? barContent.implicitWidth : 0

  property bool settingsOpen: false
  property bool statsExpanded: false
  property string statsTab: "today" // "today" | "week"

  readonly property color panelForeground: bar ? bar.foreground : Commons.Color.foreground
  readonly property color dimForeground: Qt.darker(panelForeground, 1.45)
  readonly property string uiFont: bar ? bar.fontFamily : Style.font.family

  readonly property string barGlyph: {
    if (isPaused) return "󰏤"
    if (!isFocus && !isIdle) return "󰅶"
    return "󰔛"
  }

  readonly property color barAccentColor: {
    if (isIdle) return root.barForeground
    if (isFocus) return Commons.Color.accent
    return Qt.darker(root.barForeground, 1.15)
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

  onServiceChanged: {
    if (service) {
      service.registerPanel(root)
      syncSettingsToService()
    }
  }

  onSettingsChanged: syncSettingsToService()

  onOpenedChanged: {
    if (opened && service) {
      service.refreshClock()
    } else if (!opened) {
      settingsOpen = false
    }
  }

  Component.onCompleted: {
    if (service) {
      service.registerPanel(root)
      syncSettingsToService()
    }
  }

  Component.onDestruction: {
    if (service) service.unregisterPanel(root)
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
    fixedWidth: vertical
      ? -1
      : (root.showBarTime ? Math.max(Style.bar.iconSlot, barContent.implicitWidth + Style.space(12)) : Style.bar.iconSlot)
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

    Row {
      id: barContent
      anchors.centerIn: parent
      spacing: Style.space(5)
      scale: button.pressScale

      Item {
        width: root.showBarTime
          ? Math.ceil(barIcon.paintedWidth > 0 ? barIcon.paintedWidth : Style.bar.iconSize)
          : Style.bar.iconCanvas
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

      Text {
        id: barCountdown
        visible: root.showBarTime
        textFormat: Text.PlainText
        text: root.formattedTime
        color: root.barAccentColor
        font.family: button.fontFamily
        font.pixelSize: Style.font.body
        font.bold: root.isFocus && root.isRunning
        renderType: Text.NativeRendering
        anchors.verticalCenter: parent.verticalCenter

        Behavior on color {
          enabled: !root.bar || root.bar.foregroundAnimationEnabled
          ColorAnimation { duration: Style.duration(160) }
        }
      }
    }
  }

  // --- KeyboardPanel Popup ---

  KeyboardPanel {
    id: panel
    anchorItem: button
    owner: root
    bar: root.bar
    open: root.opened
    focusTarget: panel.loadedContent
    contentWidth: panel.fittedContentWidth(Style.space(340))
    contentHeight: panel.fittedContentHeight(panel.loadedContentHeight)

    content: PanelKeyCatcher {
      id: keyCatcher
      anchors.fill: parent
      implicitHeight: mainColumn.implicitHeight

      readonly property bool textInputFocused: (root.isFocus && !root.goalLocked && goalInput.activeFocus)
        || customSoundInput.activeFocus
        || focusMinutesField.field.activeFocus
        || shortBreakField.field.activeFocus
        || longBreakField.field.activeFocus
        || roundsField.field.activeFocus

      blocked: textInputFocused

      onCloseRequested: {
        if (root.settingsOpen) root.settingsOpen = false
        else root.close()
      }

      onActivateRequested: {
        if (!root.settingsOpen && root.service) root.service.toggleTimer()
      }

      onTextKey: function(t, modifiers) {
        if (root.settingsOpen || !root.service) return
        if (modifiers & (Qt.ControlModifier | Qt.AltModifier | Qt.MetaModifier)) return
        var lower = t.toLowerCase()
        if (lower === "r") root.service.reset()
        else if (lower === "s") root.service.skip()
      }

      function commitGoal() {
        if (root.isFocus && !root.goalLocked && root.service) root.service.setGoal(goalInput.text)
      }

      function confirmGoal() {
        if (root.isFocus && !root.goalLocked && root.service) root.service.confirmGoal(goalInput.text)
      }

      Connections {
        target: root
        function onGoalChanged() {
          if (!goalInput.activeFocus && goalInput.text !== root.goal) {
            goalInput.text = root.goal
          }
        }
        function onGoalLockedChanged() {
          if (root.goalLocked && goalInput.activeFocus) {
            keyCatcher.forceActiveFocus()
          } else if (!root.goalLocked && goalInput.text !== root.goal) {
            goalInput.text = root.goal
          }
        }
        function onIsFocusChanged() {
          if (!root.isFocus && goalInput.activeFocus) {
            keyCatcher.forceActiveFocus()
          }
        }
      }

      Column {
        id: mainColumn
        width: parent.width
        spacing: Style.space(10)

        // --- Header: Phase Switcher + Quick Tools ---
        Row {
          id: headerRow
          width: parent.width
          spacing: Style.space(6)

          Row {
            id: phaseTabs
            spacing: Style.space(4)
            anchors.verticalCenter: parent.verticalCenter

            Button {
              text: "专注"
              foreground: root.panelForeground
              fontFamily: root.uiFont
              fontSize: Style.font.bodySmall
              horizontalPadding: Style.space(9)
              verticalPadding: Style.space(4)
              selected: root.phase === "focus" && !root.settingsOpen
              onClicked: {
                keyCatcher.forceActiveFocus()
                root.settingsOpen = false
                if (root.service && root.phase !== "focus") root.service.selectPhase("focus")
                goalInput.text = root.goal
              }
            }

            Button {
              text: "短休"
              foreground: root.panelForeground
              fontFamily: root.uiFont
              fontSize: Style.font.bodySmall
              horizontalPadding: Style.space(9)
              verticalPadding: Style.space(4)
              selected: root.phase === "short_break" && !root.settingsOpen
              onClicked: {
                keyCatcher.forceActiveFocus()
                root.settingsOpen = false
                if (root.service && root.phase !== "short_break") root.service.selectPhase("short_break")
                goalInput.text = root.goal
              }
            }

            Button {
              text: "长休"
              foreground: root.panelForeground
              fontFamily: root.uiFont
              fontSize: Style.font.bodySmall
              horizontalPadding: Style.space(9)
              verticalPadding: Style.space(4)
              selected: root.phase === "long_break" && !root.settingsOpen
              onClicked: {
                keyCatcher.forceActiveFocus()
                root.settingsOpen = false
                if (root.service && root.phase !== "long_break") root.service.selectPhase("long_break")
                goalInput.text = root.goal
              }
            }
          }

          Item {
            width: Math.max(0, headerRow.width - phaseTabs.implicitWidth - headerActions.implicitWidth - Style.space(12))
            height: 1
          }

          Row {
            id: headerActions
            spacing: Style.space(4)
            anchors.verticalCenter: parent.verticalCenter

            Button {
              iconText: root.effectiveSettings.soundEnabled ? "󰕾" : "󰖁"
              tooltipText: root.effectiveSettings.soundEnabled ? "提示音已开（点击静音）" : "已静音（点击开启）"
              foreground: root.effectiveSettings.soundEnabled ? root.panelForeground : root.dimForeground
              fontFamily: root.uiFont
              iconSize: Style.font.icon
              horizontalPadding: Style.space(6)
              verticalPadding: Style.space(4)
              onClicked: root.persistSettings({ soundEnabled: !root.effectiveSettings.soundEnabled })
            }

            Button {
              iconText: "󰒓"
              tooltipText: root.settingsOpen ? "返回计时" : "插件设置"
              foreground: root.panelForeground
              fontFamily: root.uiFont
              iconSize: Style.font.icon
              horizontalPadding: Style.space(6)
              verticalPadding: Style.space(4)
              selected: root.settingsOpen
              onClicked: root.settingsOpen = !root.settingsOpen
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
              visible: !root.goalLocked
              enabled: root.isFocus && !root.goalLocked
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
              onEditingFinished: keyCatcher.commitGoal()
              onAccepted: {
                keyCatcher.confirmGoal()
                keyCatcher.forceActiveFocus()
                if (root.isIdle && root.service) root.service.start()
              }
              Keys.onEscapePressed: {
                keyCatcher.commitGoal()
                keyCatcher.forceActiveFocus()
              }
            }

            Button {
              id: clearGoalBtn
              visible: !root.goalLocked && goalInput.text !== ""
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
                if (root.service) root.service.setGoal("")
                keyCatcher.forceActiveFocus()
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
              visible: root.goalLocked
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

            Button {
              id: primaryActionBtn
              width: controlsRow.width - skipBtn.implicitWidth - resetBtn.implicitWidth - Style.space(12)
              text: root.isRunning ? "暂停" : (root.isPaused ? "继续" : ("开始" + Model.phaseLabel(root.phase)))
              iconText: root.isRunning ? "󰏤" : "󰐊"
              foreground: root.panelForeground
              accent: Commons.Color.accent
              fontFamily: root.uiFont
              fontSize: Style.font.subtitle
              iconSize: Style.font.icon
              verticalPadding: Style.space(7)
              selected: true
              bordered: true
              onClicked: {
                keyCatcher.commitGoal()
                if (root.service) root.service.toggleTimer()
              }
            }

            Button {
              id: skipBtn
              text: "跳过"
              iconText: "󰒭"
              tooltipText: "跳过当前阶段 (S)"
              foreground: root.panelForeground
              fontFamily: root.uiFont
              fontSize: Style.font.body
              iconSize: Style.font.icon
              horizontalPadding: Style.space(10)
              verticalPadding: Style.space(7)
              bordered: true
              onClicked: {
                keyCatcher.forceActiveFocus()
                if (root.service) root.service.skip()
                goalInput.text = root.goal
              }
            }

            Button {
              id: resetBtn
              iconText: "󰑐"
              tooltipText: "重置当前计时 (R)"
              foreground: root.panelForeground
              fontFamily: root.uiFont
              iconSize: Style.font.icon
              horizontalPadding: Style.space(9)
              verticalPadding: Style.space(7)
              bordered: true
              onClicked: {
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
              foreground: root.dimForeground
              fontFamily: root.uiFont
              fontSize: Style.font.caption
              horizontalPadding: Style.space(7)
              verticalPadding: Style.space(3)
              onClicked: root.statsExpanded = !root.statsExpanded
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
                visible: root.todayRecords.length > 0
                anchors.fill: parent
                clip: true
                contentWidth: width
                contentHeight: todayListCol.implicitHeight
                boundsBehavior: Flickable.StopAtBounds

                Column {
                  id: todayListCol
                  width: parent.width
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
            text: "Space 启停 · S 跳过 · R 重置 · Esc 关闭"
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
              label: "短休（分钟）"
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
              label: "长休（分钟）"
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
              label: "长休间隔（轮）"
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
            description: "专注结束时自动进入短休或长休"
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
            onClicked: root.settingsOpen = false
          }
        }
      }
    }
  }
}
