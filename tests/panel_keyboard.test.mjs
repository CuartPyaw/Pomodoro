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

function runKeyboardHarness(qmlStepsBody) {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "pomodoro-kbd-test-"));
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
  property var borderSpec: null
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
  visible: open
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
    interval: 120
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
    }, 10000);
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
