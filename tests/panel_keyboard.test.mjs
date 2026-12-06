import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const omarchyShellDir = "/usr/share/omarchy/shell";

const hasQuickshellEnv = fs.existsSync("/usr/bin/quickshell") && fs.existsSync(omarchyShellDir);

function runKeyboardHarness(qmlStepsBody, options = {}) {
  const {
    reduceMotion = true,
    stepInterval = 120,
    useCardWrapper = false,
    barPosition = "top",
    timeoutMs = 10000,
  } = options;

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "pomodoro-qml-kbd-test-"));
  const configDir = path.join(workDir, "config");
  const uiDir = path.join(configDir, "Ui");
  const homeDir = path.join(workDir, "home");
  const runtimeDir = path.join(workDir, "runtime");

  fs.mkdirSync(uiDir, { recursive: true });
  fs.mkdirSync(homeDir, { recursive: true });
  fs.mkdirSync(runtimeDir, { recursive: true, mode: 0o700 });

  for (const name of fs.readdirSync(omarchyShellDir)) {
    if (name === "shell.qml" || name === "Ui") continue;
    fs.symlinkSync(path.join(omarchyShellDir, name), path.join(configDir, name));
  }
  for (const name of fs.readdirSync(path.join(omarchyShellDir, "Ui"))) {
    if (name === "KeyboardPanel.qml") continue;
    fs.symlinkSync(path.join(omarchyShellDir, "Ui", name), path.join(uiDir, name));
  }

  const cardBody = useCardWrapper
    ? `BorderSurface {
    id: card
    anchors.fill: parent
    color: Commons.Color.popups.background
    borderSpec: root.borderSpec
    padding: root.padding
    radius: Style.cornerRadius
    property real shown: root.open ? 1 : 0
    Behavior on shown {
      NumberAnimation {
        duration: Style.duration(shown > 0 ? 180 : 120)
        easing.type: Easing.Bezier
        easing.bezierCurve: Style.easeOut
      }
    }
    opacity: shown
    transform: Scale {
      origin.x: card.width / 2
      origin.y: 0
      xScale: 0.97 + 0.03 * card.shown
      yScale: 0.97 + 0.03 * card.shown
    }
    Item {
      id: contentHolder
      anchors.fill: parent
      anchors.margins: root.padding
      TestCase {
        id: qtest
        when: false
        name: "PomodoroKeyboardHarness"
      }
      Loader {
        id: contentLoader
        anchors.fill: parent
        focus: true
        active: root.contentRequested && root.content !== null
        sourceComponent: root.content
      }
    }
  }`
    : `Item {
    id: contentHolder
    anchors.fill: parent
    anchors.margins: root.padding
    TestCase {
      id: qtest
      when: false
      name: "PomodoroKeyboardHarness"
    }
    Loader {
      id: contentLoader
      anchors.fill: parent
      focus: true
      active: root.contentRequested && root.content !== null
      sourceComponent: root.content
    }
  }`;

  fs.writeFileSync(
    path.join(uiDir, "KeyboardPanel.qml"),
    `import QtQuick
import QtTest
import Quickshell
import qs.Commons
import qs.Commons as Commons

FloatingWindow {
  id: root
  required property Item anchorItem
  required property QtObject bar
  property var owner: null
  property int margin: 8
  property int padding: 12
  property int contentWidth: 320
  property int contentHeight: 400
  property var borderSpec: Border.surfaceSpec("popups", "border", Commons.Color.popups.border, 2)
  property bool centerOnBar: false
  property bool open: false
  property int gap: 8
  property bool popoutSwitching: false
  property bool popoutSwitchClosing: false
  property bool focusPrimed: false
  property bool yielding: false
  property Item focusTarget: null
  property Component content: null
  property bool contentRequested: false
  readonly property Item loadedContent: contentLoader.item
  readonly property real loadedContentHeight: contentLoader.item ? contentLoader.item.implicitHeight : 0
  default property alias contentItem: contentHolder.children

  implicitWidth: Math.max(contentWidth + padding * 2, 360)
  implicitHeight: Math.max(contentHeight + padding * 2, 520)
  visible: ${useCardWrapper ? "open || card.shown > 0" : "open"}
  color: "#1a1b26"

  function fittedContentWidth(w) { return w }
  function fittedContentHeight(h) { return Math.max(h, 200) }
  onOpenChanged: {
    if (open) {
      if (content) contentRequested = true
      if (focusTarget) Qt.callLater(function() {
        if (root.open && root.focusTarget) root.focusTarget.forceActiveFocus()
      })
    }
  }
  function ensureContent() { if (content) contentRequested = true }
  function close() { open = false }
  function sendKey(key, modifiers) {
    qtest.keyClick(key, modifiers || Qt.NoModifier)
  }
  function pressKey(key, modifiers) {
    qtest.keyPress(key, modifiers || Qt.NoModifier)
  }
  function releaseKey(key, modifiers) {
    qtest.keyRelease(key, modifiers || Qt.NoModifier)
  }

  ${cardBody}
}
`
  );

  const pluginUrl = `file://${repoRoot}`;
  fs.writeFileSync(
    path.join(configDir, "shell.qml"),
    `import QtQuick
import QtQuick.Controls as QQC
import Quickshell
import qs.Commons
import qs.Ui

ShellRoot {
  id: shellRoot

  property var serviceObj: null
  property var panelObj: null
  property var results: ({})
  property var testState: ({})

  QtObject {
    id: fakeShell
    function serviceFor(id) {
      return id === "ziqi.pomodoro" ? shellRoot.serviceObj : null
    }
    function updateEntryInline(moduleName, settings) {
      return true
    }
  }

  QtObject {
    id: fakeBar
    property QtObject shell: fakeShell
    property color foreground: "#ffffff"
    property color barForeground: "#ffffff"
    property string fontFamily: Style.font.family
    property bool foregroundAnimationEnabled: false
    property bool vertical: false
    property string position: "${barPosition}"
    property var screen: null
    function switchPanelFrom(p, dir) { return false }
  }

  FloatingWindow {
    id: win
    implicitWidth: 420
    implicitHeight: 80
    color: "#1a1b26"
    Item { id: host; anchors.fill: parent }
  }

  function findChild(rootItem, predicate, visited) {
    if (!rootItem) return null
    if (!visited) visited = []
    if (visited.indexOf(rootItem) !== -1) return null
    visited.push(rootItem)
    if (predicate(rootItem)) return rootItem
    var children = rootItem.children || []
    for (var i = 0; i < children.length; i++) {
      var res = findChild(children[i], predicate, visited)
      if (res) return res
    }
    if (rootItem.contentItem && rootItem.contentItem !== rootItem) {
      var res2 = findChild(rootItem.contentItem, predicate, visited)
      if (res2) return res2
    }
    if (rootItem.data) {
      for (var j = 0; j < rootItem.data.length; j++) {
        var d = rootItem.data[j]
        if (d) {
          var res3 = findChild(d, predicate, visited)
          if (res3) return res3
        }
      }
    }
    return null
  }

  function emitResult(obj) {
    console.log("HARNESS_JSON:" + JSON.stringify(obj))
    console.log("HARNESS_DONE")
  }

  Component.onCompleted: {
    Style.reduceMotion = ${reduceMotion ? "true" : "false"}
    var svcComp = Qt.createComponent("${pluginUrl}/Service.qml")
    if (svcComp.status !== Component.Ready) {
      emitResult({ error: "Service load: " + svcComp.errorString() })
      return
    }
    serviceObj = svcComp.createObject(host, { shell: fakeShell })

    var panelComp = Qt.createComponent("${pluginUrl}/Panel.qml")
    if (panelComp.status !== Component.Ready) {
      emitResult({ error: "Panel load: " + panelComp.errorString() })
      return
    }
    panelObj = panelComp.createObject(host, { bar: fakeBar, moduleName: "ziqi.pomodoro", settings: {} })
    stepTimer.start()
  }

  property int step: 0
  Timer {
    id: stepTimer
    interval: ${stepInterval}
    repeat: true
    onTriggered: {
      step++
      ${qmlStepsBody}
    }
  }
}
`
  );

  return new Promise((resolve, reject) => {
    const child = spawn("quickshell", ["-p", configDir, "--no-color"], {
      env: {
        ...process.env,
        HOME: homeDir,
        XDG_RUNTIME_DIR: runtimeDir,
        QT_QPA_PLATFORM: "offscreen",
        QT_QUICK_BACKEND: "software",
        QT_QPA_PLATFORMTHEME: "",
        QT_STYLE_OVERRIDE: "",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    let output = "";
    let finished = false;

    const cleanup = () => {
      try {
        fs.rmSync(workDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
    };

    const finish = (err, data) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      try {
        child.kill("SIGTERM");
      } catch {
        // ignore
      }
      cleanup();
      if (err) reject(err);
      else resolve(data);
    };

    const onChunk = (chunk) => {
      output += chunk.toString("utf8");
      if (output.includes("HARNESS_DONE")) {
        const match = output.match(/HARNESS_JSON:(\{.*\})/);
        if (!match) {
          finish(new Error(`Harness finished without JSON payload:\n${output}`));
          return;
        }
        try {
          finish(null, JSON.parse(match[1]));
        } catch (parseErr) {
          finish(new Error(`Invalid harness JSON: ${parseErr.message}\n${output}`));
        }
      }
    };

    child.stdout.on("data", onChunk);
    child.stderr.on("data", onChunk);
    child.on("error", (err) => finish(err));
    child.on("exit", () => {
      if (!finished) {
        finish(new Error(`Quickshell exited before HARNESS_DONE:\n${output}`));
      }
    });

    const timer = setTimeout(() => {
      finish(new Error(`Quickshell harness timed out:\n${output}`));
    }, timeoutMs);
  });
}

test(
  "pure-keyboard workflow handles smart auto-focus, goal re-edit, auto-close, and command shortcuts",
  { skip: !hasQuickshellEnv },
  async () => {
    const result = await runKeyboardHarness(`
      var kbdWin = findChild(panelObj, function(it) { return it && typeof it.sendKey === "function" })
      var keyCatcher = findChild(panelObj, function(it) { return it && typeof it.enterGoalInput === "function" })
      var goalInput = findChild(panelObj, function(it) { return it && it.placeholderText && it.placeholderText.indexOf("专注做什么") !== -1 })
      var goalCapsule = findChild(panelObj, function(it) { return it && it.radius > 0 && it.children && it.children.length === 2 && it.border && it.border.width === 1 })
      var footerHint = findChild(panelObj, function(it) { return it && typeof it.text === "string" && it.horizontalAlignment === Text.AlignHCenter && it.elide === Text.ElideRight })

      if (step === 1) {
        // 1. Open in idle focus -> auto-focuses goalInput
        panelObj.open()
      } else if (step === 2) {
        results.idleOpen = {
          opened: panelObj.opened,
          goalActiveFocus: goalInput.activeFocus,
          blocked: keyCatcher.blocked,
          footer: footerHint.text
        }
        // 2. Empty goalInput + Space -> starts timer & auto-closes panel
        kbdWin.sendKey(Qt.Key_Space)
        results.afterEmptySpace = {
          status: serviceObj.status,
          phase: serviceObj.phase,
          opened: panelObj.opened,
          goalLocked: serviceObj.goalLocked
        }
        // 3. Reopen while running -> focuses keyCatcher, NOT goalInput
        panelObj.open()
      } else if (step === 4) {
        results.runningReopen = {
          opened: panelObj.opened,
          goalActiveFocus: goalInput.activeFocus,
          keyCatcherActiveFocus: keyCatcher.activeFocus,
          blocked: keyCatcher.blocked,
          footer: footerHint.text
        }
        // Space in command mode pauses timer and keeps panel open
        kbdWin.sendKey(Qt.Key_Space)
        results.afterPauseSpace = {
          status: serviceObj.status,
          opened: panelObj.opened
        }
        // 4. Command mode 'i' focuses goalInput; typing + Enter locks capsule and returns to keyCatcher (keeps open when paused)
        kbdWin.sendKey(Qt.Key_I)
        results.afterI = {
          goalActiveFocus: goalInput.activeFocus,
          blocked: keyCatcher.blocked,
          footer: footerHint.text
        }
        goalInput.text = "写键盘流测试"
        kbdWin.sendKey(Qt.Key_Return)
        results.afterPausedEnter = {
          goal: serviceObj.goal,
          goalLocked: serviceObj.goalLocked,
          opened: panelObj.opened,
          goalActiveFocus: goalInput.activeFocus,
          keyCatcherActiveFocus: keyCatcher.activeFocus,
          blocked: keyCatcher.blocked,
          capsuleVisible: goalCapsule.visible,
          inputVisible: goalInput.visible
        }
        // 5a. Locked capsule + 'i' unlocks for edit; modifying + Esc cancels & restores original capsule
        kbdWin.sendKey(Qt.Key_I)
        results.reeditEnter = {
          editingLockedGoal: keyCatcher.editingLockedGoal,
          inputVisible: goalInput.visible,
          capsuleVisible: goalCapsule.visible,
          goalActiveFocus: goalInput.activeFocus,
          inputText: goalInput.text,
          footer: footerHint.text
        }
        goalInput.text = "临时改歪了"
        kbdWin.sendKey(Qt.Key_Escape)
        results.reeditEsc = {
          editingLockedGoal: keyCatcher.editingLockedGoal,
          goal: serviceObj.goal,
          goalLocked: serviceObj.goalLocked,
          opened: panelObj.opened,
          capsuleVisible: goalCapsule.visible,
          inputVisible: goalInput.visible,
          keyCatcherActiveFocus: keyCatcher.activeFocus,
          inputText: goalInput.text
        }
        // 5b. '/' re-enters locked edit, new text + Enter updates locked goal
        kbdWin.sendKey(Qt.Key_Slash)
        goalInput.text = "已修改的目标"
        kbdWin.sendKey(Qt.Key_Return)
        results.reeditConfirm = {
          goal: serviceObj.goal,
          goalLocked: serviceObj.goalLocked,
          capsuleVisible: goalCapsule.visible,
          keyCatcherActiveFocus: keyCatcher.activeFocus
        }
        // 5c. 'i' + empty text + Enter clears and unlocks goal
        kbdWin.sendKey(Qt.Key_I)
        goalInput.text = "   "
        kbdWin.sendKey(Qt.Key_Return)
        results.reeditClear = {
          goal: serviceObj.goal,
          goalLocked: serviceObj.goalLocked,
          capsuleVisible: goalCapsule.visible,
          inputVisible: goalInput.visible
        }
        // 6. Reset to idle, close and reopen -> Enter locks goal & returns to command mode without starting/closing
        kbdWin.sendKey(Qt.Key_R)
        panelObj.close()
        panelObj.open()
      } else if (step === 6) {
        kbdWin.sendKey(Qt.Key_Return)
        results.idleEmptyEnter = {
          status: serviceObj.status,
          goal: serviceObj.goal,
          goalLocked: serviceObj.goalLocked,
          opened: panelObj.opened,
          keyCatcherActiveFocus: keyCatcher.activeFocus
        }
        kbdWin.sendKey(Qt.Key_I)
        goalInput.text = "专注交付"
        kbdWin.sendKey(Qt.Key_Return)
        results.idleEnterConfirm = {
          status: serviceObj.status,
          goal: serviceObj.goal,
          goalLocked: serviceObj.goalLocked,
          opened: panelObj.opened,
          goalActiveFocus: goalInput.activeFocus,
          keyCatcherActiveFocus: keyCatcher.activeFocus,
          blocked: keyCatcher.blocked,
          capsuleVisible: goalCapsule.visible,
          inputVisible: goalInput.visible
        }
        kbdWin.sendKey(Qt.Key_Space)
        results.afterLockedSpaceStart = {
          status: serviceObj.status,
          goal: serviceObj.goal,
          goalLocked: serviceObj.goalLocked,
          opened: panelObj.opened
        }
        // 7. Reset to idle, reopen, type draft, test 2-stage Esc
        serviceObj.reset()
        panelObj.open()
      } else if (step === 8) {
        goalInput.text = "未完成草稿"
        goalInput.cursorPosition = goalInput.text.length
        // 8. Non-empty input + Space does NOT start timer and inserts a space
        kbdWin.sendKey(Qt.Key_Space)
        kbdWin.sendKey(Qt.Key_A)
        results.nonEmptySpace = {
          status: serviceObj.status,
          opened: panelObj.opened,
          inputText: goalInput.text
        }
        // 1st Esc returns to command mode keeping draft
        kbdWin.sendKey(Qt.Key_Escape)
        results.firstEsc = {
          opened: panelObj.opened,
          goalActiveFocus: goalInput.activeFocus,
          keyCatcherActiveFocus: keyCatcher.activeFocus,
          blocked: keyCatcher.blocked,
          goal: serviceObj.goal,
          goalLocked: serviceObj.goalLocked
        }
        // 9. Command-mode shortcuts: 1/2/3 no-op, S transitions phases (stays command mode!), M, Tab, l/h, comma
        kbdWin.sendKey(Qt.Key_2)
        kbdWin.sendKey(Qt.Key_3)
        kbdWin.sendKey(Qt.Key_1)
        var afterDigits = serviceObj.phase
        kbdWin.sendKey(Qt.Key_S)
        var afterSkipToBreak = { phase: serviceObj.phase, footer: footerHint.text }
        kbdWin.sendKey(Qt.Key_S)
        var afterSkipBackToFocus = {
          phase: serviceObj.phase,
          goalActiveFocus: goalInput.activeFocus,
          keyCatcherActiveFocus: keyCatcher.activeFocus
        }
        var soundBefore = panelObj.effectiveSettings.soundEnabled
        kbdWin.sendKey(Qt.Key_M)
        var soundAfter = panelObj.effectiveSettings.soundEnabled
        kbdWin.sendKey(Qt.Key_Tab)
        var statsAfterTab1 = { expanded: panelObj.statsExpanded, tab: panelObj.statsTab }
        kbdWin.sendKey(Qt.Key_L)
        var statsAfterL = panelObj.statsTab
        kbdWin.sendKey(Qt.Key_H)
        var statsAfterH = panelObj.statsTab
        kbdWin.sendKey(Qt.Key_Tab)
        var statsAfterTab2 = panelObj.statsExpanded
        kbdWin.sendKey(Qt.Key_Comma)
        var settingsAfterComma1 = panelObj.settingsOpen
        kbdWin.sendKey(Qt.Key_Comma)
        var settingsAfterComma2 = panelObj.settingsOpen

        results.commands = {
          afterDigits: afterDigits,
          afterSkipToBreak: afterSkipToBreak,
          afterSkipBackToFocus: afterSkipBackToFocus,
          soundChanged: soundBefore !== soundAfter,
          statsAfterTab1: statsAfterTab1,
          statsAfterL: statsAfterL,
          statsAfterH: statsAfterH,
          statsAfterTab2: statsAfterTab2,
          settingsAfterComma1: settingsAfterComma1,
          settingsAfterComma2: settingsAfterComma2
        }

        // 2nd Esc closes panel
        kbdWin.sendKey(Qt.Key_Escape)
        results.secondEscClosed = !panelObj.opened

        emitResult(results)
      }
    `);

    assert.equal(result.error, undefined);

    assert.deepEqual(result.idleOpen, {
      opened: true,
      goalActiveFocus: true,
      blocked: true,
      footer: "Enter 锁定目标 · Space 直接开始 · Esc 返回",
    });

    assert.deepEqual(result.afterEmptySpace, {
      status: "running",
      phase: "focus",
      opened: false,
      goalLocked: false,
    });

    assert.deepEqual(result.runningReopen, {
      opened: true,
      goalActiveFocus: false,
      keyCatcherActiveFocus: true,
      blocked: false,
      footer: "Space 启停 · i 目标 · S 结束 · R 重置 · Esc 关闭",
    });

    assert.deepEqual(result.afterPauseSpace, {
      status: "paused",
      opened: true,
    });

    assert.deepEqual(result.afterI, {
      goalActiveFocus: true,
      blocked: true,
      footer: "Enter 锁定目标 · Esc 返回",
    });

    assert.deepEqual(result.afterPausedEnter, {
      goal: "写键盘流测试",
      goalLocked: true,
      opened: true,
      goalActiveFocus: false,
      keyCatcherActiveFocus: true,
      blocked: false,
      capsuleVisible: true,
      inputVisible: false,
    });

    assert.deepEqual(result.reeditEnter, {
      editingLockedGoal: true,
      inputVisible: true,
      capsuleVisible: false,
      goalActiveFocus: true,
      inputText: "写键盘流测试",
      footer: "Enter 确认修改 · Esc 取消",
    });

    assert.deepEqual(result.reeditEsc, {
      editingLockedGoal: false,
      goal: "写键盘流测试",
      goalLocked: true,
      opened: true,
      capsuleVisible: true,
      inputVisible: false,
      keyCatcherActiveFocus: true,
      inputText: "写键盘流测试",
    });

    assert.deepEqual(result.reeditConfirm, {
      goal: "已修改的目标",
      goalLocked: true,
      capsuleVisible: true,
      keyCatcherActiveFocus: true,
    });

    assert.deepEqual(result.reeditClear, {
      goal: "",
      goalLocked: false,
      capsuleVisible: false,
      inputVisible: true,
    });

    assert.deepEqual(result.idleEmptyEnter, {
      status: "idle",
      goal: "",
      goalLocked: false,
      opened: true,
      keyCatcherActiveFocus: true,
    });

    assert.deepEqual(result.idleEnterConfirm, {
      status: "idle",
      goal: "专注交付",
      goalLocked: true,
      opened: true,
      goalActiveFocus: false,
      keyCatcherActiveFocus: true,
      blocked: false,
      capsuleVisible: true,
      inputVisible: false,
    });

    assert.deepEqual(result.afterLockedSpaceStart, {
      status: "running",
      goal: "专注交付",
      goalLocked: true,
      opened: false,
    });

    assert.equal(result.nonEmptySpace.status, "idle");
    assert.equal(result.nonEmptySpace.opened, true);
    assert.equal(result.nonEmptySpace.inputText, "未完成草稿 a");

    assert.deepEqual(result.firstEsc, {
      opened: true,
      goalActiveFocus: false,
      keyCatcherActiveFocus: true,
      blocked: false,
      goal: "未完成草稿 a",
      goalLocked: false,
    });

    assert.deepEqual(result.commands, {
      afterDigits: "focus",
      afterSkipToBreak: {
        phase: "short_break",
        footer: "Space 启停 · S 结束 · R 重置 · Esc 关闭",
      },
      afterSkipBackToFocus: {
        phase: "focus",
        goalActiveFocus: false,
        keyCatcherActiveFocus: true,
      },
      soundChanged: true,
      statsAfterTab1: { expanded: true, tab: "today" },
      statsAfterL: "week",
      statsAfterH: "today",
      statsAfterTab2: false,
      settingsAfterComma1: true,
      settingsAfterComma2: false,
    });

    assert.equal(result.secondEscClosed, true);
  }
);

test(
  "defers panel close until Space release while keeping Enter/Esc immediate",
  { skip: !hasQuickshellEnv },
  async () => {
    const result = await runKeyboardHarness(`
      var kbdWin = findChild(panelObj, function(it) { return it && typeof it.sendKey === "function" })
      var keyCatcher = findChild(panelObj, function(it) { return it && typeof it.enterGoalInput === "function" })
      var goalInput = findChild(panelObj, function(it) { return it && it.placeholderText && it.placeholderText.indexOf("专注做什么") !== -1 })

      if (step === 1) {
        panelObj.open()
      } else if (step === 2) {
        // 1. Empty goalInput: Space press starts timer immediately but waits for Space release to close
        kbdWin.pressKey(Qt.Key_Space)
        results.emptyPressed = {
          status: serviceObj.status,
          opened: panelObj.opened,
          pendingClose: keyCatcher.pendingCloseOnSpaceRelease,
          blocked: keyCatcher.blocked,
          keyCatcherActiveFocus: keyCatcher.activeFocus
        }
        // Holding Space (repeat press) or hitting other command keys must not pause/skip/reset
        kbdWin.pressKey(Qt.Key_Space)
        kbdWin.sendKey(Qt.Key_S)
        kbdWin.sendKey(Qt.Key_R)
        results.emptyWhileHeld = {
          status: serviceObj.status,
          phase: serviceObj.phase,
          opened: panelObj.opened,
          pendingClose: keyCatcher.pendingCloseOnSpaceRelease
        }
        // Releasing Space closes the panel and clears pendingCloseOnSpaceRelease
        kbdWin.releaseKey(Qt.Key_Space)
        results.emptyReleased = {
          status: serviceObj.status,
          opened: panelObj.opened,
          pendingClose: keyCatcher.pendingCloseOnSpaceRelease
        }

        // 2. Reopen while running -> Space pauses and does NOT set pendingCloseOnSpaceRelease
        panelObj.open()
      } else if (step === 3) {
        kbdWin.pressKey(Qt.Key_Space)
        results.runningPausePressed = {
          status: serviceObj.status,
          opened: panelObj.opened,
          pendingClose: keyCatcher.pendingCloseOnSpaceRelease
        }
        kbdWin.releaseKey(Qt.Key_Space)
        results.runningPauseReleased = {
          status: serviceObj.status,
          opened: panelObj.opened,
          pendingClose: keyCatcher.pendingCloseOnSpaceRelease
        }

        // 3. Reset to idle, enter command mode (Esc from empty goalInput), then Space press/release
        kbdWin.sendKey(Qt.Key_R)
        kbdWin.pressKey(Qt.Key_Space)
        results.commandPressed = {
          status: serviceObj.status,
          opened: panelObj.opened,
          pendingClose: keyCatcher.pendingCloseOnSpaceRelease,
          blocked: keyCatcher.blocked
        }
        kbdWin.releaseKey(Qt.Key_Space)
        results.commandReleased = {
          status: serviceObj.status,
          opened: panelObj.opened,
          pendingClose: keyCatcher.pendingCloseOnSpaceRelease
        }

        // 4. Reopen, reset to idle, then test Enter closes immediately on press (before release)
        panelObj.open()
      } else if (step === 4) {
        kbdWin.sendKey(Qt.Key_R)
        kbdWin.pressKey(Qt.Key_Return)
        results.enterPressed = {
          status: serviceObj.status,
          opened: panelObj.opened,
          pendingClose: keyCatcher.pendingCloseOnSpaceRelease
        }
        kbdWin.releaseKey(Qt.Key_Return)

        // 5. Reopen while running, Esc closes immediately on press (before release)
        panelObj.open()
      } else if (step === 5) {
        kbdWin.pressKey(Qt.Key_Escape)
        results.escPressed = {
          opened: panelObj.opened,
          pendingClose: keyCatcher.pendingCloseOnSpaceRelease
        }
        kbdWin.releaseKey(Qt.Key_Escape)

        // 6. External close while Space is still held clears pendingCloseOnSpaceRelease cleanly
        panelObj.open()
      } else if (step === 6) {
        kbdWin.sendKey(Qt.Key_R)
        kbdWin.pressKey(Qt.Key_Space)
        var beforeExternalClose = {
          status: serviceObj.status,
          opened: panelObj.opened,
          pendingClose: keyCatcher.pendingCloseOnSpaceRelease
        }
        panelObj.close()
        var afterExternalClose = {
          opened: panelObj.opened,
          pendingClose: keyCatcher.pendingCloseOnSpaceRelease
        }
        kbdWin.releaseKey(Qt.Key_Space)
        panelObj.open()
        results.externalClose = {
          before: beforeExternalClose,
          after: afterExternalClose
        }
      } else if (step === 7) {
        results.reopenClean = {
          opened: panelObj.opened,
          pendingClose: keyCatcher.pendingCloseOnSpaceRelease,
          status: serviceObj.status
        }
        emitResult(results)
      }
    `);

    assert.equal(result.error, undefined);

    assert.deepEqual(result.emptyPressed, {
      status: "running",
      opened: true,
      pendingClose: true,
      blocked: true,
      keyCatcherActiveFocus: true,
    });
    assert.deepEqual(result.emptyWhileHeld, {
      status: "running",
      phase: "focus",
      opened: true,
      pendingClose: true,
    });
    assert.deepEqual(result.emptyReleased, {
      status: "running",
      opened: false,
      pendingClose: false,
    });

    assert.deepEqual(result.runningPausePressed, {
      status: "paused",
      opened: true,
      pendingClose: false,
    });
    assert.deepEqual(result.runningPauseReleased, {
      status: "paused",
      opened: true,
      pendingClose: false,
    });

    assert.deepEqual(result.commandPressed, {
      status: "running",
      opened: true,
      pendingClose: true,
      blocked: true,
    });
    assert.deepEqual(result.commandReleased, {
      status: "running",
      opened: false,
      pendingClose: false,
    });

    assert.deepEqual(result.enterPressed, {
      status: "running",
      opened: false,
      pendingClose: false,
    });

    assert.deepEqual(result.escPressed, {
      opened: false,
      pendingClose: false,
    });

    assert.deepEqual(result.externalClose, {
      before: {
        status: "running",
        opened: true,
        pendingClose: true,
      },
      after: {
        opened: false,
        pendingClose: false,
      },
    });

    assert.deepEqual(result.reopenClean, {
      opened: true,
      pendingClose: false,
      status: "running",
    });
  }
);

test(
  "early focus completion updates button label, commits goal, and counts elapsed minutes when >= 1 minute",
  { skip: !hasQuickshellEnv },
  async () => {
    const result = await runKeyboardHarness(`
      var kbdWin = findChild(panelObj, function(it) { return it && typeof it.sendKey === "function" })
      var keyCatcher = findChild(panelObj, function(it) { return it && typeof it.enterGoalInput === "function" })
      var goalInput = findChild(panelObj, function(it) { return it && it.placeholderText && it.placeholderText.indexOf("专注做什么") !== -1 })
      var skipBtn = findChild(panelObj, function(it) { return it && typeof it.clicked === "function" && it.text === "结束" })
      var footerHint = findChild(panelObj, function(it) { return it && typeof it.text === "string" && it.horizontalAlignment === Text.AlignHCenter && it.elide === Text.ElideRight })

      if (step === 1) {
        panelObj.persistSettings({ soundEnabled: false })
        panelObj.open()
      } else if (step === 2) {
        results.idleFocus = {
          btnText: skipBtn.text,
          btnIcon: skipBtn.iconText,
          footer: footerHint.text
        }

        // Start running focus and reopen to inspect active "完成" state
        kbdWin.sendKey(Qt.Key_Space)
        panelObj.open()
      } else if (step === 4) {
        results.runningFocus = {
          btnText: skipBtn.text,
          btnIcon: skipBtn.iconText,
          tooltip: skipBtn.tooltipText,
          footer: footerHint.text
        }

        // Pause -> stays "完成"; < 1 min skip does not count
        kbdWin.sendKey(Qt.Key_Space)
        results.pausedFocus = {
          btnText: skipBtn.text,
          btnIcon: skipBtn.iconText,
          footer: footerHint.text
        }
        skipBtn.clicked()
        results.underMinuteSkip = {
          phase: serviceObj.phase,
          status: serviceObj.status,
          todayCount: serviceObj.todayCount,
          todayMinutes: serviceObj.todayMinutes,
          completedInCycle: serviceObj.completedInCycle,
          btnText: skipBtn.text,
          footer: footerHint.text
        }

        // Return to focus, type draft goal (uncommitted), start, simulate 14m40s elapsed, press S -> commits goal & counts 15m
        kbdWin.sendKey(Qt.Key_S)
        kbdWin.sendKey(Qt.Key_I)
        goalInput.text = "提前完成草稿"
        kbdWin.sendKey(Qt.Key_Escape)
        kbdWin.sendKey(Qt.Key_Space)
        panelObj.open()
      } else if (step === 6) {
        // Shift endAtMs backward so 14m40s of 25m has elapsed
        var st = JSON.parse(JSON.stringify(serviceObj.timerState))
        st.endAtMs = Date.now() - (14 * 60000 + 40000) + st.durationMs
        serviceObj.timerState = st
        kbdWin.sendKey(Qt.Key_I)
        goalInput.text = "提前完成最终目标"
        // Press S via skipBtn click while goalInput still has uncommitted text
        skipBtn.clicked()
        results.earlyComplete = {
          phase: serviceObj.phase,
          status: serviceObj.status,
          todayCount: serviceObj.todayCount,
          todayMinutes: serviceObj.todayMinutes,
          completedInCycle: serviceObj.completedInCycle,
          goal: serviceObj.goal,
          goalLocked: serviceObj.goalLocked,
          inputText: goalInput.text,
          recordMinutes: serviceObj.todayRecords.length > 0 ? serviceObj.todayRecords[0].minutes : -1,
          recordGoal: serviceObj.todayRecords.length > 0 ? serviceObj.todayRecords[0].goal : ""
        }
        emitResult(results)
      }
    `);

    assert.equal(result.error, undefined);

    assert.deepEqual(result.idleFocus, {
      btnText: "结束",
      btnIcon: "󰒭",
      footer: "Enter 锁定目标 · Space 直接开始 · Esc 返回",
    });

    assert.deepEqual(result.runningFocus, {
      btnText: "结束",
      btnIcon: "󰄬",
      tooltip: "提前结束本轮专注 (S)（满 1 分钟计入）",
      footer: "Space 启停 · i 目标 · S 结束 · R 重置 · Esc 关闭",
    });

    assert.deepEqual(result.pausedFocus, {
      btnText: "结束",
      btnIcon: "󰄬",
      footer: "Space 启停 · i 目标 · S 结束 · R 重置 · Esc 关闭",
    });

    assert.deepEqual(result.underMinuteSkip, {
      phase: "short_break",
      status: "idle",
      todayCount: 0,
      todayMinutes: 0,
      completedInCycle: 0,
      btnText: "结束",
      footer: "Space 启停 · S 结束 · R 重置 · Esc 关闭",
    });

    assert.deepEqual(result.earlyComplete, {
      phase: "short_break",
      status: "idle",
      todayCount: 1,
      todayMinutes: 15,
      completedInCycle: 1,
      goal: "",
      goalLocked: false,
      inputText: "",
      recordMinutes: 15,
      recordGoal: "提前完成最终目标",
    });
  }
);

test(
  "disables manual phase switching via 1/2/3 keys and header tabs during idle, running, and paused sessions",
  { skip: !hasQuickshellEnv },
  async () => {
    const result = await runKeyboardHarness(`
      var kbdWin = findChild(panelObj, function(it) { return it && typeof it.sendKey === "function" })
      var goalInput = findChild(panelObj, function(it) { return it && it.placeholderText && it.placeholderText.indexOf("专注做什么") !== -1 })

      if (step === 1) {
        panelObj.open()
      } else if (step === 2) {
        var phaseTabBtn = findChild(panelObj, function(it) {
          return it && typeof it.clicked === "function" && (it.text === "专注" || it.text === "小憩" || it.text === "休整")
        })
        results.hasPhaseTabButton = phaseTabBtn !== null

        // Exit goalInput to command mode and press 2, 3, 1 while idle
        kbdWin.sendKey(Qt.Key_Escape)
        kbdWin.sendKey(Qt.Key_2)
        kbdWin.sendKey(Qt.Key_3)
        kbdWin.sendKey(Qt.Key_1)
        results.afterIdleKeys = {
          phase: serviceObj.phase,
          status: serviceObj.status
        }

        // Lock a goal, start focus, and reopen panel
        kbdWin.sendKey(Qt.Key_I)
        goalInput.text = "核心需求"
        kbdWin.sendKey(Qt.Key_Return)
        kbdWin.sendKey(Qt.Key_Space)
        panelObj.open()
      } else if (step === 4) {
        var endAtBeforeRunning = serviceObj.timerState.endAtMs
        kbdWin.sendKey(Qt.Key_2)
        kbdWin.sendKey(Qt.Key_3)
        kbdWin.sendKey(Qt.Key_1)
        results.afterRunningKeys = {
          phase: serviceObj.phase,
          status: serviceObj.status,
          endAtUnchanged: serviceObj.timerState.endAtMs === endAtBeforeRunning,
          goal: serviceObj.goal,
          goalLocked: serviceObj.goalLocked
        }

        // Pause focus and press 2, 3, 1
        kbdWin.sendKey(Qt.Key_Space)
        var remainingBeforePaused = serviceObj.remainingMs
        kbdWin.sendKey(Qt.Key_2)
        kbdWin.sendKey(Qt.Key_3)
        kbdWin.sendKey(Qt.Key_1)
        results.afterPausedKeys = {
          phase: serviceObj.phase,
          status: serviceObj.status,
          remainingUnchanged: serviceObj.remainingMs === remainingBeforePaused,
          goal: serviceObj.goal,
          goalLocked: serviceObj.goalLocked
        }

        // While paused in focus, enter goal input and type 2, 3, 1
        kbdWin.sendKey(Qt.Key_I)
        var inputFocused = goalInput.activeFocus
        kbdWin.sendKey(Qt.Key_2)
        kbdWin.sendKey(Qt.Key_3)
        kbdWin.sendKey(Qt.Key_1)
        results.afterPausedGoalInput = {
          inputFocused: inputFocused,
          phase: serviceObj.phase,
          status: serviceObj.status,
          textEndsWith231: goalInput.text.endsWith("231")
        }
        kbdWin.sendKey(Qt.Key_Escape)

        // Advance to short_break via S (< 1m elapsed), start short_break, and press 1, 2, 3
        kbdWin.sendKey(Qt.Key_S)
        kbdWin.sendKey(Qt.Key_Space)
        var breakEndAtBefore = serviceObj.timerState.endAtMs
        kbdWin.sendKey(Qt.Key_1)
        kbdWin.sendKey(Qt.Key_2)
        kbdWin.sendKey(Qt.Key_3)
        results.afterBreakRunningKeys = {
          phase: serviceObj.phase,
          status: serviceObj.status,
          endAtUnchanged: serviceObj.timerState.endAtMs === breakEndAtBefore
        }

        emitResult(results)
      }
    `);

    assert.equal(result.error, undefined);
    assert.equal(result.hasPhaseTabButton, false);
    assert.deepEqual(result.afterIdleKeys, {
      phase: "focus",
      status: "idle",
    });
    assert.deepEqual(result.afterRunningKeys, {
      phase: "focus",
      status: "running",
      endAtUnchanged: true,
      goal: "核心需求",
      goalLocked: true,
    });
    assert.deepEqual(result.afterPausedKeys, {
      phase: "focus",
      status: "paused",
      remainingUnchanged: true,
      goal: "核心需求",
      goalLocked: true,
    });
    assert.deepEqual(result.afterPausedGoalInput, {
      inputFocused: true,
      phase: "focus",
      status: "paused",
      textEndsWith231: true,
    });
    assert.deepEqual(result.afterBreakRunningKeys, {
      phase: "short_break",
      status: "running",
      endAtUnchanged: true,
    });
  }
);

test(
  "plays 3-beat press-pop-retract animation on idle focus start across Space hold, click, Enter, interrupts, and bar edges",
  { skip: !hasQuickshellEnv },
  async () => {
    const result = await runKeyboardHarness(
      `
      var kbdWin = findChild(panelObj, function(it) { return it && typeof it.sendKey === "function" })
      var buttonItem = findChild(panelObj, function(it) { return it && typeof it.pressScale === "number" })
      var card = findChild(panelObj, function(it) { return it && typeof it.shown === "number" && "borderSpec" in it })
      var keyCatcher = findChild(panelObj, function(it) { return it && typeof it.enterGoalInput === "function" })
      var goalInput = findChild(panelObj, function(it) { return it && it.placeholderText && it.placeholderText.indexOf("专注做什么") !== -1 })
      var primaryBtn = findChild(panelObj, function(it) { return it && typeof it.clicked === "function" && it.selected === true && it.bordered === true && it.text.indexOf("开始") !== -1 })

      if (!shellRoot.testState.init) {
        shellRoot.testState.init = true
        shellRoot.testState.stage = "openForSpaceHold"
        shellRoot.testState.ticksInStage = 0
        shellRoot.testState.phaseHistory = []
        shellRoot.testState.retractSample = null
        panelObj.focusClosePhaseChanged.connect(function() {
          shellRoot.testState.phaseHistory.push(panelObj.focusClosePhase)
          if (panelObj.focusClosePhase === "retracting") {
            results.atRetractStart = {
              opened: panelObj.opened,
              scale: panelObj.focusCloseScaleValue,
              offset: panelObj.focusCloseOffset
            }
          }
        })
      }

      if (panelObj.focusClosePhase === "retracting") {
        shellRoot.testState.retractSample = {
          scale: panelObj.focusCloseScaleValue,
          offset: panelObj.focusCloseOffset
        }
      }

      shellRoot.testState.ticksInStage++

      if (shellRoot.testState.stage === "openForSpaceHold") {
        if (shellRoot.testState.ticksInStage === 1) {
          panelObj.open()
        } else if (shellRoot.testState.ticksInStage >= 3 && goalInput && goalInput.activeFocus) {
          results.anchorIdle = {
            isNotButton: kbdWin.anchorItem !== buttonItem,
            anchorX: kbdWin.anchorItem.x,
            anchorWidth: kbdWin.anchorItem.width,
            slotWidth: Style.bar.iconSlot,
            buttonWidth: buttonItem.width
          }
          shellRoot.testState.phaseHistory = []
          kbdWin.pressKey(Qt.Key_Space)
          results.spacePressed = {
            status: serviceObj.status,
            opened: panelObj.opened,
            phase: panelObj.focusClosePhase,
            waitingRelease: panelObj.focusCloseWaitingRelease,
            pendingClose: keyCatcher.pendingCloseOnSpaceRelease,
            blocked: keyCatcher.blocked,
            attachedToCard: panelObj.focusCloseAttachedToCard,
            cardTransformCount: card ? card.transform.length : -1
          }
          shellRoot.testState.stage = "holdSpace"
          shellRoot.testState.ticksInStage = 0
        }
      } else if (shellRoot.testState.stage === "holdSpace") {
        if (shellRoot.testState.ticksInStage === 5) {
          // ~100ms held: press animation (60ms) has settled at 0.985 while waiting for release
          kbdWin.sendKey(Qt.Key_S)
          kbdWin.sendKey(Qt.Key_R)
          results.whileHeld = {
            status: serviceObj.status,
            phase: panelObj.focusClosePhase,
            scale: Math.round(panelObj.focusCloseScaleValue * 1000) / 1000,
            offset: Math.round(panelObj.focusCloseOffset * 100) / 100,
            opened: panelObj.opened
          }
          kbdWin.releaseKey(Qt.Key_Space)
          results.spaceReleased = {
            phase: panelObj.focusClosePhase,
            waitingRelease: panelObj.focusCloseWaitingRelease,
            pendingClose: keyCatcher.pendingCloseOnSpaceRelease,
            opened: panelObj.opened
          }
          shellRoot.testState.stage = "waitSpaceAnimDone"
          shellRoot.testState.ticksInStage = 0
        }
      } else if (shellRoot.testState.stage === "waitSpaceAnimDone") {
        if (panelObj.focusClosePhase === "popping" && !results.popSample) {
          results.popSample = {
            scale: panelObj.focusCloseScaleValue,
            offset: panelObj.focusCloseOffset,
            opened: panelObj.opened
          }
        }
        if (panelObj.focusClosePhase === "idle" && shellRoot.testState.ticksInStage >= 2) {
          results.spaceAnimDone = {
            history: shellRoot.testState.phaseHistory.slice(),
            opened: panelObj.opened,
            scale: panelObj.focusCloseScaleValue,
            offset: panelObj.focusCloseOffset,
            retractObserved: shellRoot.testState.retractSample !== null
              && shellRoot.testState.retractSample.offset <= 0
              && shellRoot.testState.retractSample.scale <= 1.018
          }
          // Non-idle pause + manual Esc must NOT trigger bounce
          panelObj.open()
          shellRoot.testState.stage = "checkNonIdleAndEsc"
          shellRoot.testState.ticksInStage = 0
        }
      } else if (shellRoot.testState.stage === "checkNonIdleAndEsc") {
        if (shellRoot.testState.ticksInStage >= 3 && panelObj.revealProgress >= 1) {
          results.anchorRunning = {
            isNotButton: kbdWin.anchorItem !== buttonItem,
            anchorX: kbdWin.anchorItem.x,
            anchorWidth: kbdWin.anchorItem.width,
            slotWidth: Style.bar.iconSlot,
            buttonWidth: buttonItem.width,
            revealProgress: panelObj.revealProgress
          }
          shellRoot.testState.phaseHistory = []
          kbdWin.sendKey(Qt.Key_Space)
          results.pauseDuringRun = {
            status: serviceObj.status,
            opened: panelObj.opened,
            phase: panelObj.focusClosePhase
          }
          kbdWin.sendKey(Qt.Key_Escape)
          results.manualEscClose = {
            opened: panelObj.opened,
            phase: panelObj.focusClosePhase,
            historyLen: shellRoot.testState.phaseHistory.length
          }
          // Skip to short_break, start break -> no bounce
          serviceObj.skip()
          panelObj.open()
          shellRoot.testState.stage = "checkBreakStart"
          shellRoot.testState.ticksInStage = 0
        }
      } else if (shellRoot.testState.stage === "checkBreakStart") {
        if (shellRoot.testState.ticksInStage === 3) {
          shellRoot.testState.phaseHistory = []
          kbdWin.sendKey(Qt.Key_Space)
          results.breakStart = {
            phase: serviceObj.phase,
            status: serviceObj.status,
            opened: panelObj.opened,
            animPhase: panelObj.focusClosePhase,
            historyLen: shellRoot.testState.phaseHistory.length
          }
          // Reset back to idle focus, test primary button click auto-chain
          serviceObj.reset()
          if (serviceObj.phase !== "focus") serviceObj.skip()
          shellRoot.testState.phaseHistory = []
          primaryBtn.clicked()
          results.buttonClickStart = {
            status: serviceObj.status,
            phase: panelObj.focusClosePhase,
            opened: panelObj.opened
          }
          shellRoot.testState.stage = "waitButtonAnimDone"
          shellRoot.testState.ticksInStage = 0
        }
      } else if (shellRoot.testState.stage === "waitButtonAnimDone") {
        if (panelObj.focusClosePhase === "idle" && shellRoot.testState.ticksInStage >= 2) {
          results.buttonAnimDone = {
            history: shellRoot.testState.phaseHistory.slice(),
            opened: panelObj.opened,
            scale: panelObj.focusCloseScaleValue,
            offset: panelObj.focusCloseOffset
          }
          // Reset to idle, test Enter in command mode auto-chain
          serviceObj.reset()
          panelObj.open()
          shellRoot.testState.stage = "enterCommandModeAndStart"
          shellRoot.testState.ticksInStage = 0
        }
      } else if (shellRoot.testState.stage === "enterCommandModeAndStart") {
        if (shellRoot.testState.ticksInStage === 3) {
          kbdWin.sendKey(Qt.Key_Escape)
          shellRoot.testState.phaseHistory = []
          kbdWin.sendKey(Qt.Key_Return)
          results.enterStart = {
            status: serviceObj.status,
            phase: panelObj.focusClosePhase,
            opened: panelObj.opened
          }
          shellRoot.testState.stage = "waitEnterAnimDone"
          shellRoot.testState.ticksInStage = 0
        }
      } else if (shellRoot.testState.stage === "waitEnterAnimDone") {
        if (panelObj.focusClosePhase === "idle" && shellRoot.testState.ticksInStage >= 2) {
          results.enterAnimDone = {
            history: shellRoot.testState.phaseHistory.slice(),
            opened: panelObj.opened,
            scale: panelObj.focusCloseScaleValue,
            offset: panelObj.focusCloseOffset
          }
          // Test Esc interrupt during Space hold/pressing
          serviceObj.reset()
          panelObj.open()
          shellRoot.testState.stage = "testEscInterrupt"
          shellRoot.testState.ticksInStage = 0
        }
      } else if (shellRoot.testState.stage === "testEscInterrupt") {
        if (shellRoot.testState.ticksInStage === 3) {
          kbdWin.pressKey(Qt.Key_Space)
          var beforeEsc = panelObj.focusClosePhase
          kbdWin.sendKey(Qt.Key_Escape)
          kbdWin.releaseKey(Qt.Key_Space)
          results.escInterrupt = {
            beforeEsc: beforeEsc,
            phase: panelObj.focusClosePhase,
            opened: panelObj.opened,
            pendingClose: keyCatcher.pendingCloseOnSpaceRelease,
            scale: panelObj.focusCloseScaleValue,
            offset: panelObj.focusCloseOffset
          }
          // Test reopen interrupt during retracting
          serviceObj.reset()
          panelObj.open()
          shellRoot.testState.stage = "triggerRetractInterrupt"
          shellRoot.testState.ticksInStage = 0
        }
      } else if (shellRoot.testState.stage === "triggerRetractInterrupt") {
        if (shellRoot.testState.ticksInStage === 3) {
          kbdWin.sendKey(Qt.Key_Escape)
          kbdWin.sendKey(Qt.Key_Return)
          shellRoot.testState.stage = "waitRetractToInterrupt"
          shellRoot.testState.ticksInStage = 0
        }
      } else if (shellRoot.testState.stage === "waitRetractToInterrupt") {
        if (panelObj.focusClosePhase === "retracting") {
          panelObj.open()
          results.reopenInterrupt = {
            opened: panelObj.opened,
            phase: panelObj.focusClosePhase,
            scale: panelObj.focusCloseScaleValue,
            offset: panelObj.focusCloseOffset
          }
          // Test 4-edge offset mapping
          panelObj.focusCloseOffset = 6
          fakeBar.position = "top"
          var topOff = [panelObj.focusCloseOffsetX, panelObj.focusCloseOffsetY]
          fakeBar.position = "bottom"
          var bottomOff = [panelObj.focusCloseOffsetX, panelObj.focusCloseOffsetY]
          fakeBar.position = "left"
          var leftOff = [panelObj.focusCloseOffsetX, panelObj.focusCloseOffsetY]
          fakeBar.position = "right"
          var rightOff = [panelObj.focusCloseOffsetX, panelObj.focusCloseOffsetY]
          panelObj.focusCloseOffset = 0
          results.edgeOffsets = {
            top: topOff,
            bottom: bottomOff,
            left: leftOff,
            right: rightOff
          }
          emitResult(results)
        }
      }
      `,
      {
        reduceMotion: false,
        stepInterval: 20,
        useCardWrapper: true,
        timeoutMs: 12000,
      }
    );

    assert.equal(result.error, undefined);

    assert.equal(result.anchorIdle.isNotButton, true);
    assert.equal(result.anchorIdle.anchorX, 0);
    assert.equal(result.anchorIdle.anchorWidth, result.anchorIdle.slotWidth);
    assert.equal(result.anchorIdle.buttonWidth, result.anchorIdle.slotWidth);

    assert.equal(result.anchorRunning.isNotButton, true);
    assert.equal(result.anchorRunning.anchorX, 0);
    assert.equal(result.anchorRunning.anchorWidth, result.anchorRunning.slotWidth);
    assert.equal(result.anchorRunning.revealProgress, 1);
    assert.ok(result.anchorRunning.buttonWidth > result.anchorRunning.slotWidth);

    assert.deepEqual(result.spacePressed, {
      status: "running",
      opened: true,
      phase: "pressing",
      waitingRelease: true,
      pendingClose: true,
      blocked: true,
      attachedToCard: true,
      cardTransformCount: 3,
    });

    assert.deepEqual(result.whileHeld, {
      status: "running",
      phase: "pressing",
      scale: 0.985,
      offset: 0,
      opened: true,
    });

    assert.deepEqual(result.spaceReleased, {
      phase: "popping",
      waitingRelease: false,
      pendingClose: false,
      opened: true,
    });

    assert.equal(result.atRetractStart.opened, false);
    assert.ok(Math.abs(result.atRetractStart.scale - 1.018) < 0.005);
    assert.ok(result.atRetractStart.offset > 4);

    assert.deepEqual(result.spaceAnimDone, {
      history: ["pressing", "popping", "retracting", "idle"],
      opened: false,
      scale: 1,
      offset: 0,
      retractObserved: true,
    });

    assert.deepEqual(result.pauseDuringRun, {
      status: "paused",
      opened: true,
      phase: "idle",
    });

    assert.deepEqual(result.manualEscClose, {
      opened: false,
      phase: "idle",
      historyLen: 0,
    });

    assert.deepEqual(result.breakStart, {
      phase: "short_break",
      status: "running",
      opened: true,
      animPhase: "idle",
      historyLen: 0,
    });

    assert.deepEqual(result.buttonClickStart, {
      status: "running",
      phase: "pressing",
      opened: true,
    });

    assert.deepEqual(result.buttonAnimDone, {
      history: ["pressing", "popping", "retracting", "idle"],
      opened: false,
      scale: 1,
      offset: 0,
    });

    assert.deepEqual(result.enterStart, {
      status: "running",
      phase: "pressing",
      opened: true,
    });

    assert.deepEqual(result.enterAnimDone, {
      history: ["pressing", "popping", "retracting", "idle"],
      opened: false,
      scale: 1,
      offset: 0,
    });

    assert.deepEqual(result.escInterrupt, {
      beforeEsc: "pressing",
      phase: "idle",
      opened: false,
      pendingClose: false,
      scale: 1,
      offset: 0,
    });

    assert.deepEqual(result.reopenInterrupt, {
      opened: true,
      phase: "idle",
      scale: 1,
      offset: 0,
    });

    assert.deepEqual(result.edgeOffsets, {
      top: [0, 6],
      bottom: [0, -6],
      left: [6, 0],
      right: [-6, 0],
    });
  }
);

test(
  "Today records keyboard scrolling (j/k and Up/Down), scrollbar visibility, clamping, and lifecycle resets",
  { skip: !hasQuickshellEnv },
  async () => {
    const result = await runKeyboardHarness(`
      function localDateKey(ms) {
        var d = new Date(ms)
        var y = d.getFullYear()
        var m = d.getMonth() + 1
        var day = d.getDate()
        return y + "-" + (m < 10 ? "0" + m : "" + m) + "-" + (day < 10 ? "0" + day : "" + day)
      }
      function makeRecords(count) {
        var now = serviceObj.clockNowMs || Date.now()
        var dk = localDateKey(now)
        var recs = []
        for (var i = 0; i < count; i++) {
          recs.push({
            id: "rec-" + i,
            dateKey: dk,
            completedAtMs: now - i * 60000,
            minutes: 25,
            goal: "任务 " + (i + 1)
          })
        }
        return { version: 1, records: recs }
      }

      var kbdWin = findChild(panelObj, function(it) { return it && typeof it.sendKey === "function" })
      var keyCatcher = findChild(panelObj, function(it) { return it && typeof it.enterGoalInput === "function" })
      var goalInput = findChild(panelObj, function(it) { return it && it.placeholderText && it.placeholderText.indexOf("专注做什么") !== -1 })
      var todayRecordsFlick = findChild(panelObj, function(it) { return it && it.objectName === "todayRecordsFlick" })
      var todayRecordsScrollBar = findChild(panelObj, function(it) { return it && it.objectName === "todayRecordsScrollBar" })
      var todayRecordsScrollThumb = findChild(panelObj, function(it) { return it && it.objectName === "todayRecordsScrollThumb" })

      if (step === 1) {
        serviceObj.history = makeRecords(2)
        panelObj.open()
      } else if (step === 2) {
        kbdWin.sendKey(Qt.Key_Escape)
        kbdWin.sendKey(Qt.Key_Tab)
      } else if (step === 3) {
        results.twoRecords = {
          count: serviceObj.todayRecords.length,
          canScroll: todayRecordsFlick.canScroll,
          scrollBarVisible: todayRecordsScrollBar.visible,
          contentY: todayRecordsFlick.contentY
        }
        serviceObj.history = makeRecords(10)
      } else if (step === 4) {
        results.tenRecordsInitial = {
          count: serviceObj.todayRecords.length,
          canScroll: todayRecordsFlick.canScroll,
          scrollBarVisible: todayRecordsScrollBar.visible,
          maxScroll: todayRecordsFlick.maxScroll,
          halfPageStep: todayRecordsFlick.halfPageStep,
          contentY: todayRecordsFlick.contentY,
          thumbY: todayRecordsScrollThumb.y,
          scrollBarHeight: todayRecordsScrollBar.height,
          thumbHeight: todayRecordsScrollThumb.height
        }
        kbdWin.sendKey(Qt.Key_Tab)
        kbdWin.sendKey(Qt.Key_J)
        kbdWin.sendKey(Qt.Key_Down)
        results.collapsedScroll = {
          expanded: panelObj.statsExpanded,
          contentY: todayRecordsFlick.contentY
        }
        kbdWin.sendKey(Qt.Key_Tab)
      } else if (step === 5) {
        kbdWin.sendKey(Qt.Key_J)
        results.afterFirstJ = {
          contentY: todayRecordsFlick.contentY,
          expected: Math.min(todayRecordsFlick.maxScroll, todayRecordsFlick.halfPageStep),
          thumbY: todayRecordsScrollThumb.y
        }
        kbdWin.sendKey(Qt.Key_Down)
        results.afterDown = {
          contentY: todayRecordsFlick.contentY
        }
        for (var n = 0; n < 6; n++) kbdWin.sendKey(Qt.Key_J)
        results.atBottom = {
          contentY: todayRecordsFlick.contentY,
          maxScroll: todayRecordsFlick.maxScroll,
          thumbY: todayRecordsScrollThumb.y,
          expectedThumbY: todayRecordsScrollBar.height - todayRecordsScrollThumb.height
        }
        kbdWin.sendKey(Qt.Key_K)
        results.afterK = {
          contentY: todayRecordsFlick.contentY,
          expected: Math.max(0, todayRecordsFlick.maxScroll - todayRecordsFlick.halfPageStep)
        }
        for (var u = 0; u < 8; u++) kbdWin.sendKey(Qt.Key_Up)
        results.atTop = {
          contentY: todayRecordsFlick.contentY,
          thumbY: todayRecordsScrollThumb.y
        }

        kbdWin.sendKey(Qt.Key_J)
        var yBeforeTabSwitch = todayRecordsFlick.contentY
        kbdWin.sendKey(Qt.Key_L)
        var yAfterWeekSwitch = todayRecordsFlick.contentY
        kbdWin.sendKey(Qt.Key_J)
        kbdWin.sendKey(Qt.Key_Down)
        var yOnWeekAfterKeys = todayRecordsFlick.contentY
        results.weekSwitch = {
          tab: panelObj.statsTab,
          yBeforeTabSwitch: yBeforeTabSwitch,
          yAfterWeekSwitch: yAfterWeekSwitch,
          yOnWeekAfterKeys: yOnWeekAfterKeys
        }
        kbdWin.sendKey(Qt.Key_H)
      } else if (step === 6) {
        kbdWin.sendKey(Qt.Key_J)
        var yBeforeCollapse = todayRecordsFlick.contentY
        kbdWin.sendKey(Qt.Key_Tab)
        results.collapseReset = {
          yBeforeCollapse: yBeforeCollapse,
          expanded: panelObj.statsExpanded,
          contentY: todayRecordsFlick.contentY
        }
        kbdWin.sendKey(Qt.Key_Tab)
      } else if (step === 7) {
        kbdWin.sendKey(Qt.Key_J)
        var yBeforeClose = todayRecordsFlick.contentY
        kbdWin.sendKey(Qt.Key_Escape)
        results.closeReset = {
          yBeforeClose: yBeforeClose,
          opened: panelObj.opened,
          contentY: todayRecordsFlick.contentY
        }
        panelObj.open()
        panelObj.statsExpanded = true
      } else if (step === 8) {
        var blockedBefore = keyCatcher.blocked
        var goalFocusBefore = goalInput.activeFocus
        kbdWin.sendKey(Qt.Key_J)
        kbdWin.sendKey(Qt.Key_K)
        results.inputBlocked = {
          blockedBefore: blockedBefore,
          goalFocusBefore: goalFocusBefore,
          goalText: goalInput.text,
          contentY: todayRecordsFlick.contentY
        }
        kbdWin.sendKey(Qt.Key_Escape)
      } else if (step === 9) {
        kbdWin.sendKey(Qt.Key_J)
        var scrolledY = todayRecordsFlick.contentY
        kbdWin.sendKey(Qt.Key_Space)
        results.spaceStartsTimer = {
          scrolledY: scrolledY,
          status: serviceObj.status
        }
        emitResult(results)
      }
    `);

    assert.equal(result.error, undefined);

    assert.deepEqual(result.twoRecords, {
      count: 2,
      canScroll: false,
      scrollBarVisible: false,
      contentY: 0,
    });

    assert.equal(result.tenRecordsInitial.count, 10);
    assert.equal(result.tenRecordsInitial.canScroll, true);
    assert.equal(result.tenRecordsInitial.scrollBarVisible, true);
    assert.ok(result.tenRecordsInitial.maxScroll > 0);
    assert.ok(result.tenRecordsInitial.halfPageStep >= 24);
    assert.equal(result.tenRecordsInitial.contentY, 0);
    assert.equal(result.tenRecordsInitial.thumbY, 0);
    assert.ok(result.tenRecordsInitial.thumbHeight < result.tenRecordsInitial.scrollBarHeight);

    assert.deepEqual(result.collapsedScroll, {
      expanded: false,
      contentY: 0,
    });

    assert.equal(result.afterFirstJ.contentY, result.afterFirstJ.expected);
    assert.ok(result.afterFirstJ.contentY > 0);
    assert.ok(result.afterFirstJ.thumbY > 0);

    assert.ok(result.afterDown.contentY > result.afterFirstJ.contentY);

    assert.equal(result.atBottom.contentY, result.atBottom.maxScroll);
    assert.equal(result.atBottom.thumbY, result.atBottom.expectedThumbY);

    assert.equal(result.afterK.contentY, result.afterK.expected);
    assert.ok(result.afterK.contentY < result.atBottom.maxScroll);

    assert.deepEqual(result.atTop, {
      contentY: 0,
      thumbY: 0,
    });

    assert.equal(result.weekSwitch.tab, "week");
    assert.ok(result.weekSwitch.yBeforeTabSwitch > 0);
    assert.equal(result.weekSwitch.yAfterWeekSwitch, 0);
    assert.equal(result.weekSwitch.yOnWeekAfterKeys, 0);

    assert.ok(result.collapseReset.yBeforeCollapse > 0);
    assert.equal(result.collapseReset.expanded, false);
    assert.equal(result.collapseReset.contentY, 0);

    assert.ok(result.closeReset.yBeforeClose > 0);
    assert.equal(result.closeReset.opened, false);
    assert.equal(result.closeReset.contentY, 0);

    assert.deepEqual(result.inputBlocked, {
      blockedBefore: true,
      goalFocusBefore: true,
      goalText: "jk",
      contentY: 0,
    });

    assert.ok(result.spaceStartsTimer.scrolledY > 0);
    assert.equal(result.spaceStartsTimer.status, "running");
  }
);

test(
  "Today records smooth scroll animation accumulates rapid presses when reduceMotion is false",
  { skip: !hasQuickshellEnv },
  async () => {
    const result = await runKeyboardHarness(
      `
      function localDateKey(ms) {
        var d = new Date(ms)
        var y = d.getFullYear()
        var m = d.getMonth() + 1
        var day = d.getDate()
        return y + "-" + (m < 10 ? "0" + m : "" + m) + "-" + (day < 10 ? "0" + day : "" + day)
      }
      function makeRecords(count) {
        var now = serviceObj.clockNowMs || Date.now()
        var dk = localDateKey(now)
        var recs = []
        for (var i = 0; i < count; i++) {
          recs.push({
            id: "rec-" + i,
            dateKey: dk,
            completedAtMs: now - i * 60000,
            minutes: 25,
            goal: "任务 " + (i + 1)
          })
        }
        return { version: 1, records: recs }
      }

      var kbdWin = findChild(panelObj, function(it) { return it && typeof it.sendKey === "function" })
      var todayRecordsFlick = findChild(panelObj, function(it) { return it && it.objectName === "todayRecordsFlick" })

      if (step === 1) {
        serviceObj.history = makeRecords(12)
        panelObj.open()
      } else if (step === 2) {
        kbdWin.sendKey(Qt.Key_Escape)
        kbdWin.sendKey(Qt.Key_Tab)
      } else if (step === 3) {
        var halfStep = todayRecordsFlick.halfPageStep
        var maxScroll = todayRecordsFlick.maxScroll
        kbdWin.sendKey(Qt.Key_J)
        kbdWin.sendKey(Qt.Key_J)
        results.afterDoubleJ = {
          scrollTargetY: todayRecordsFlick.scrollTargetY,
          expectedTargetY: Math.min(maxScroll, halfStep * 2),
          halfStep: halfStep,
          maxScroll: maxScroll
        }
      } else if (step === 5) {
        results.afterJSettled = {
          contentY: todayRecordsFlick.contentY,
          scrollTargetY: todayRecordsFlick.scrollTargetY
        }
        kbdWin.sendKey(Qt.Key_K)
        kbdWin.sendKey(Qt.Key_K)
        results.afterDoubleK = {
          scrollTargetY: todayRecordsFlick.scrollTargetY
        }
      } else if (step === 7) {
        results.afterKSettled = {
          contentY: todayRecordsFlick.contentY,
          scrollTargetY: todayRecordsFlick.scrollTargetY
        }
        emitResult(results)
      }
    `,
      { reduceMotion: false, stepInterval: 140 }
    );

    assert.equal(result.error, undefined);
    assert.ok(result.afterDoubleJ.maxScroll > result.afterDoubleJ.halfStep);
    assert.equal(result.afterDoubleJ.scrollTargetY, result.afterDoubleJ.expectedTargetY);
    assert.ok(result.afterDoubleJ.scrollTargetY > result.afterDoubleJ.halfStep);

    assert.ok(Math.abs(result.afterJSettled.contentY - result.afterJSettled.scrollTargetY) < 0.5);
    assert.equal(result.afterDoubleK.scrollTargetY, 0);
    assert.ok(Math.abs(result.afterKSettled.contentY - result.afterKSettled.scrollTargetY) < 0.5);
    assert.equal(result.afterKSettled.contentY, 0);
  }
);
