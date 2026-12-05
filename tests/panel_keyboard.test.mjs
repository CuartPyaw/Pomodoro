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
        // 6. Reset to idle, close and reopen -> type goal + Enter starts & auto-closes
        kbdWin.sendKey(Qt.Key_R)
        panelObj.close()
        panelObj.open()
      } else if (step === 6) {
        goalInput.text = "专注交付"
        kbdWin.sendKey(Qt.Key_Return)
        results.idleEnterStart = {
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
        // 9. Command-mode shortcuts: 2, 3, 1 (stays command mode!), M, Tab, l/h, comma
        kbdWin.sendKey(Qt.Key_2)
        var after2 = { phase: serviceObj.phase, footer: footerHint.text }
        kbdWin.sendKey(Qt.Key_3)
        var after3 = serviceObj.phase
        kbdWin.sendKey(Qt.Key_1)
        var after1 = {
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
          after2: after2,
          after3: after3,
          after1: after1,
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
      footer: "Enter 锁定并开始 · Space 直接开始 · Esc 返回",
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
      footer: "Space 启停 · i 目标 · S 跳过 · R 重置 · Esc 关闭",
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

    assert.deepEqual(result.idleEnterStart, {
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
      after2: {
        phase: "short_break",
        footer: "Space 启停 · S 跳过 · R 重置 · Esc 关闭",
      },
      after3: "long_break",
      after1: {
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
