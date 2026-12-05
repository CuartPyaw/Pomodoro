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

function runPanelHarness(qmlStepsBody) {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "pomodoro-qml-test-"));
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
  onOpenChanged: { if (open && content) contentRequested = true }
  function ensureContent() { if (content) contentRequested = true }
  function close() { open = false }

  Item {
    id: contentHolder
    anchors.fill: parent
    anchors.margins: root.padding
    Loader {
      id: contentLoader
      anchors.fill: parent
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
  property var savedSettings: ({})
  property int saveCalls: 0

  QtObject {
    id: fakeShell
    function serviceFor(id) {
      return id === "ziqi.pomodoro" ? shellRoot.serviceObj : null
    }
    function updateEntryInline(moduleName, settings) {
      shellRoot.saveCalls++
      shellRoot.savedSettings = JSON.parse(JSON.stringify(settings))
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
    }, 8000);
  });
}

test(
  "typing new durations and clicking 完成设置 immediately updates panel and restores keyboard focus",
  { skip: !hasQuickshellEnv },
  async () => {
    const result = await runPanelHarness(`
      if (step === 1) {
        panelObj.open()
        panelObj.settingsOpen = true
      } else if (step === 2) {
        var focusField = findChild(panelObj, function(it) { return it && it.label === "专注（分钟）" && it.field })
        var shortField = findChild(panelObj, function(it) { return it && it.label === "小憩（分钟）" && it.field })
        var roundsField = findChild(panelObj, function(it) { return it && it.label === "休整间隔（轮）" && it.field })
        var soundField = findChild(panelObj, function(it) { return it && it.placeholderText && it.placeholderText.indexOf("自定义提示音") !== -1 })
        var doneBtn = findChild(panelObj, function(it) { return it && it.text === "完成设置" && typeof it.clicked === "function" })
        var settingsToggleBtn = findChild(panelObj, function(it) { return it && it.iconText === "󰒓" && typeof it.clicked === "function" })
        var keyCatcher = findChild(panelObj, function(it) { return it && typeof it.blocked === "boolean" && typeof it.commitGoal === "function" })

        // 1. Type "10" into focusMinutesField and click "完成设置" directly without pressing Enter
        var focusInput = focusField.field.contentItem
        focusInput.forceActiveFocus()
        focusInput.selectAll()
        focusInput.remove(0, focusInput.text.length)
        focusInput.insert(0, "10")
        doneBtn.clicked()

        var afterFocusDone = {
          formattedTime: panelObj.formattedTime,
          settingsOpen: panelObj.settingsOpen,
          effectiveFocus: panelObj.effectiveSettings.focusMinutes,
          serviceFocus: serviceObj.settings.focusMinutes,
          savedFocus: shellRoot.savedSettings.focusMinutes,
          inputActiveFocus: focusInput.activeFocus,
          keyCatcherBlocked: keyCatcher.blocked
        }

        // 2. Switch to short_break, open settings, type "3" into shortBreakField, click "完成设置"
        serviceObj.selectPhase("short_break")
        panelObj.settingsOpen = true
        var shortInput = shortField.field.contentItem
        shortInput.forceActiveFocus()
        shortInput.selectAll()
        shortInput.remove(0, shortInput.text.length)
        shortInput.insert(0, "3")
        doneBtn.clicked()

        var afterShortDone = {
          formattedTime: panelObj.formattedTime,
          effectiveShort: panelObj.effectiveSettings.shortBreakMinutes,
          serviceShort: serviceObj.settings.shortBreakMinutes,
          keyCatcherBlocked: keyCatcher.blocked
        }

        // 3. Open settings, type "6" into roundsField, leave via header gear button
        serviceObj.selectPhase("focus")
        panelObj.settingsOpen = true
        var roundsInput = roundsField.field.contentItem
        roundsInput.forceActiveFocus()
        roundsInput.selectAll()
        roundsInput.remove(0, roundsInput.text.length)
        roundsInput.insert(0, "6")
        settingsToggleBtn.clicked()

        var afterGearToggle = {
          settingsOpen: panelObj.settingsOpen,
          effectiveRounds: panelObj.effectiveSettings.roundsBeforeLongBreak,
          keyCatcherBlocked: keyCatcher.blocked
        }

        // 4. Open settings, edit customSoundInput and click "完成设置" without Enter
        panelObj.settingsOpen = true
        soundField.forceActiveFocus()
        soundField.text = "/tmp/bell.ogg"
        doneBtn.clicked()

        var afterSoundDone = {
          soundPath: panelObj.effectiveSettings.customSoundPath,
          serviceSoundPath: serviceObj.settings.customSoundPath,
          keyCatcherBlocked: keyCatcher.blocked
        }

        // 5. Out-of-range value "999" clamps to 180 and normalizes input display text
        panelObj.settingsOpen = true
        focusInput.forceActiveFocus()
        focusInput.selectAll()
        focusInput.remove(0, focusInput.text.length)
        focusInput.insert(0, "999")
        doneBtn.clicked()

        var afterClampDone = {
          formattedTime: panelObj.formattedTime,
          effectiveFocus: panelObj.effectiveSettings.focusMinutes,
          displayText: focusInput.text
        }

        // 6. Empty input preserves previous valid duration and restores field text
        panelObj.settingsOpen = true
        focusInput.forceActiveFocus()
        focusInput.selectAll()
        focusInput.remove(0, focusInput.text.length)
        doneBtn.clicked()

        var afterEmptyDone = {
          formattedTime: panelObj.formattedTime,
          effectiveFocus: panelObj.effectiveSettings.focusMinutes,
          displayText: focusInput.text
        }

        // 7. Closing panel while editing a duration also commits it
        panelObj.settingsOpen = true
        focusInput.forceActiveFocus()
        focusInput.selectAll()
        focusInput.remove(0, focusInput.text.length)
        focusInput.insert(0, "20")
        panelObj.close()

        var afterPanelClose = {
          opened: panelObj.opened,
          settingsOpen: panelObj.settingsOpen,
          formattedTime: panelObj.formattedTime,
          effectiveFocus: panelObj.effectiveSettings.focusMinutes
        }

        emitResult({
          afterFocusDone: afterFocusDone,
          afterShortDone: afterShortDone,
          afterGearToggle: afterGearToggle,
          afterSoundDone: afterSoundDone,
          afterClampDone: afterClampDone,
          afterEmptyDone: afterEmptyDone,
          afterPanelClose: afterPanelClose
        })
      }
    `);

    assert.equal(result.error, undefined);

    assert.deepEqual(result.afterFocusDone, {
      formattedTime: "10:00",
      settingsOpen: false,
      effectiveFocus: 10,
      serviceFocus: 10,
      savedFocus: 10,
      inputActiveFocus: false,
      keyCatcherBlocked: false,
    });

    assert.deepEqual(result.afterShortDone, {
      formattedTime: "03:00",
      effectiveShort: 3,
      serviceShort: 3,
      keyCatcherBlocked: false,
    });

    assert.deepEqual(result.afterGearToggle, {
      settingsOpen: false,
      effectiveRounds: 6,
      keyCatcherBlocked: false,
    });

    assert.deepEqual(result.afterSoundDone, {
      soundPath: "/tmp/bell.ogg",
      serviceSoundPath: "/tmp/bell.ogg",
      keyCatcherBlocked: false,
    });

    assert.deepEqual(result.afterClampDone, {
      formattedTime: "180:00",
      effectiveFocus: 180,
      displayText: "180",
    });

    assert.deepEqual(result.afterEmptyDone, {
      formattedTime: "180:00",
      effectiveFocus: 180,
      displayText: "180",
    });

    assert.deepEqual(result.afterPanelClose, {
      opened: false,
      settingsOpen: false,
      formattedTime: "20:00",
      effectiveFocus: 20,
    });
  }
);
