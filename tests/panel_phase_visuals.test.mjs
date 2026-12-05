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

const INITIAL_COLORS_TOML = [
  'mode = "dark"',
  'foreground = "#cdd6f4"',
  'background = "#1e1e2e"',
  'accent = "#7aa2f7"',
  'green = "#9ece6a"',
  'magenta = "#ad8ee6"',
  ""
].join("\n");

const UPDATED_COLORS_TOML = [
  'mode = "dark"',
  'foreground = "#d3c6aa"',
  'background = "#2d353b"',
  'accent = "#3d7bff"',
  'green = "#40a02b"',
  'magenta = "#ea76cb"',
  ""
].join("\n");

function runPhaseVisualsHarness() {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "pomodoro-phase-vis-test-"));
  const configDir = path.join(workDir, "config");
  const uiDir = path.join(configDir, "Ui");
  const homeDir = path.join(workDir, "home");
  const themeDir = path.join(homeDir, ".local/state/omarchy/current/theme");
  const runtimeDir = path.join(workDir, "runtime");

  fs.mkdirSync(uiDir, { recursive: true });
  fs.mkdirSync(themeDir, { recursive: true });
  fs.mkdirSync(runtimeDir, { recursive: true, mode: 0o700 });

  const colorsTomlPath = path.join(themeDir, "colors.toml");
  fs.writeFileSync(colorsTomlPath, INITIAL_COLORS_TOML);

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
  onOpenChanged: {
    if (open && content) contentRequested = true
  }
  function ensureContent() { if (content) contentRequested = true }
  function close() { open = false }

  Item {
    id: contentHolder
    anchors.fill: parent
    anchors.margins: root.padding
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
import qs.Commons as Commons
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

  function snapshotBar() {
    var barCountdown = findChild(panelObj, function(it) {
      return it && typeof it.text === "string" && it.text === panelObj.barCountdownText && it.font && it.font.pixelSize === Style.font.body && it.renderType === Text.NativeRendering
    })
    return {
      phase: panelObj.phase,
      status: panelObj.status,
      glyph: panelObj.barGlyph,
      accentColor: String(panelObj.barAccentColor).toLowerCase(),
      phaseColor: String(panelObj.phaseColor).toLowerCase(),
      bold: panelObj.barCountdownBold,
      countdownTextBold: barCountdown ? barCountdown.font.bold : null
    }
  }

  function snapshotControls() {
    var kbPanel = findChild(panelObj, function(it) {
      return it && it.loadedContent !== undefined
    })
    var loaded = kbPanel ? kbPanel.loadedContent : null
    var primaryBtn = findChild(loaded, function(it) {
      return it && typeof it.clicked === "function" && it.selected === true && it.bordered === true && (it.text === "暂停" || it.text === "继续" || it.text.indexOf("开始") === 0)
    })
    var skipBtn = findChild(loaded, function(it) {
      return it && typeof it.clicked === "function" && it.text === "结束"
    })
    var resetBtn = findChild(loaded, function(it) {
      return it && typeof it.clicked === "function" && it.text === "重置"
    })
    var controlsRow = primaryBtn ? primaryBtn.parent : null
    return {
      controlsRowWidth: controlsRow ? Math.round(controlsRow.width) : null,
      controlsRowSpacing: controlsRow ? controlsRow.spacing : null,
      primary: primaryBtn ? {
        text: primaryBtn.text,
        width: primaryBtn.width,
        height: primaryBtn.height,
        implicitWidth: primaryBtn.implicitWidth,
        fontSize: primaryBtn.fontSize,
        iconSize: primaryBtn.iconSize,
        selected: primaryBtn.selected
      } : null,
      skip: skipBtn ? {
        text: skipBtn.text,
        width: skipBtn.width,
        height: skipBtn.height,
        implicitWidth: skipBtn.implicitWidth,
        fontSize: skipBtn.fontSize,
        iconSize: skipBtn.iconSize,
        selected: skipBtn.selected
      } : null,
      reset: resetBtn ? {
        text: resetBtn.text,
        iconText: resetBtn.iconText,
        tooltipText: resetBtn.tooltipText,
        width: resetBtn.width,
        height: resetBtn.height,
        implicitWidth: resetBtn.implicitWidth,
        fontSize: resetBtn.fontSize,
        iconSize: resetBtn.iconSize,
        selected: resetBtn.selected
      } : null
    }
  }

  function snapshotPanel() {
    var kbPanel = findChild(panelObj, function(it) {
      return it && it.loadedContent !== undefined
    })
    var loaded = kbPanel ? kbPanel.loadedContent : null
    var titleText = findChild(loaded, function(it) {
      return it && typeof it.text === "string" && it.text === "番茄钟"
    })
    var headerIcon = (titleText && titleText.parent && titleText.parent.children && titleText.parent.children.length > 0)
      ? titleText.parent.children[0]
      : null
    var statusLabel = findChild(loaded, function(it) {
      return it && typeof it.text === "string" && it.text === panelObj.statusText
    })
    var heroTime = findChild(loaded, function(it) {
      return it && typeof it.text === "string" && it.text === panelObj.formattedTime && it.font && it.font.bold === true
    })
    var progressTrack = findChild(loaded, function(it) {
      return it && it.clip === true && it.children && it.children.length === 1 && Math.round(it.height) === Math.round(Style.space(3))
    })
    var progressFill = progressTrack ? progressTrack.children[0] : null
    var primaryBtn = findChild(loaded, function(it) {
      return it && typeof it.text === "string" && (it.text === "暂停" || it.text === "继续" || it.text.indexOf("开始") === 0) && it.accent !== undefined
    })
    return {
      phase: panelObj.phase,
      status: panelObj.status,
      headerIconGlyph: headerIcon ? headerIcon.text : null,
      headerIconColor: headerIcon ? String(headerIcon.color).toLowerCase() : null,
      statusLabelColor: statusLabel ? String(statusLabel.color).toLowerCase() : null,
      heroTimeColor: heroTime ? String(heroTime.color).toLowerCase() : null,
      progressFillColor: progressFill ? String(progressFill.color).toLowerCase() : null,
      primaryBtnAccent: primaryBtn ? String(primaryBtn.accent).toLowerCase() : null
    }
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
    interval: 180
    repeat: true
    onTriggered: {
      step++
      if (step === 1) {
        serviceObj.syncSettings({ roundsBeforeLongBreak: 2 })
        panelObj.open()
      } else if (step === 2) {
        results.loadedThemeColors = {
          accent: String(Commons.Color.accent).toLowerCase(),
          shortBreak: String(serviceObj.shortBreakColor).toLowerCase(),
          longBreak: String(serviceObj.longBreakColor).toLowerCase()
        }
        results.focusIdleBar = snapshotBar()
        results.focusIdleControls = snapshotControls()
        serviceObj.start()
      } else if (step === 4) {
        results.focusRunningBar = snapshotBar()
        results.focusRunningPanel = snapshotPanel()
        results.focusRunningControls = snapshotControls()
        serviceObj.pause()
      } else if (step === 6) {
        results.focusPausedBar = snapshotBar()
        results.focusPausedPanel = snapshotPanel()
        results.focusPausedControls = snapshotControls()
        var kbPanelForReset = findChild(panelObj, function(it) { return it && it.loadedContent !== undefined })
        var resetBtn = findChild(kbPanelForReset ? kbPanelForReset.loadedContent : null, function(it) {
          return it && typeof it.clicked === "function" && it.text === "重置"
        })
        if (resetBtn) resetBtn.clicked()
        results.afterResetClickStatus = serviceObj.status
        serviceObj.skip()
      } else if (step === 7) {
        results.shortBreakIdleBar = snapshotBar()
        serviceObj.start()
      } else if (step === 9) {
        results.shortBreakRunningBar = snapshotBar()
        results.shortBreakRunningPanel = snapshotPanel()
        serviceObj.pause()
      } else if (step === 11) {
        results.shortBreakPausedBar = snapshotBar()
        results.shortBreakPausedPanel = snapshotPanel()
        serviceObj.skip()
      } else if (step === 12) {
        // Complete the final round of the cycle so PomodoroModel advances to long_break idle
        serviceObj.timerState = {
          phase: "focus",
          status: "running",
          durationMs: 25 * 60 * 1000,
          remainingMs: 1000,
          endAtMs: Date.now() - 1000,
          completedInCycle: 1,
          goal: "",
          goalLocked: false
        }
        serviceObj.reconcileTick()
      } else if (step === 13) {
        results.longBreakIdleBar = snapshotBar()
        serviceObj.start()
      } else if (step === 15) {
        results.longBreakRunningBar = snapshotBar()
        results.longBreakRunningPanel = snapshotPanel()
        serviceObj.pause()
      } else if (step === 17) {
        results.longBreakPausedBar = snapshotBar()
        results.longBreakPausedPanel = snapshotPanel()
        console.log("REQUEST_THEME_SWAP")
      } else if (step === 18) {
        Commons.Color.loadColors(${JSON.stringify(UPDATED_COLORS_TOML)})
      } else if (step === 20) {
        results.swappedThemeColors = {
          accent: String(Commons.Color.accent).toLowerCase(),
          shortBreak: String(serviceObj.shortBreakColor).toLowerCase(),
          longBreak: String(serviceObj.longBreakColor).toLowerCase()
        }
        results.swappedLongBreakPausedBar = snapshotBar()
        emitResult(results)
      }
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
    let themeSwapped = false;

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
      if (!themeSwapped && output.includes("REQUEST_THEME_SWAP")) {
        themeSwapped = true;
        fs.writeFileSync(colorsTomlPath, UPDATED_COLORS_TOML);
      }
      if (output.includes("HARNESS_DONE")) {
        const match = output.match(/HARNESS_JSON:(\{.*\})/);
        if (!match) {
          finish(new Error(`Harness finished without JSON payload:\n${output}`));
          return;
        }
        try {
          finish(null, { ...JSON.parse(match[1]), _rawOutput: output });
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
    }, 15000);
  });
}

test(
  "three-phase bar colors/icons/weights, default popup panel colors, and live theme updates",
  { skip: !hasQuickshellEnv },
  async () => {
    const res = await runPhaseVisualsHarness();
    assert.equal(res.error, undefined);

    assert.deepEqual(res.loadedThemeColors, {
      accent: "#7aa2f7",
      shortBreak: "#9ece6a",
      longBreak: "#ad8ee6"
    });

    // Idle across all 3 phases: neutral foreground + timer outline icon
    for (const snap of [res.focusIdleBar, res.shortBreakIdleBar, res.longBreakIdleBar]) {
      assert.equal(snap.glyph, "󰔛");
      assert.equal(snap.accentColor, "#ffffff");
    }

    // Running across all 3 phases: phase-specific glyph, color, and bold countdown
    assert.equal(res.focusRunningBar.phase, "focus");
    assert.equal(res.focusRunningBar.glyph, "󰔛");
    assert.equal(res.focusRunningBar.accentColor, "#7aa2f7");
    assert.equal(res.focusRunningBar.bold, true);
    assert.equal(res.focusRunningBar.countdownTextBold, true);

    assert.equal(res.shortBreakRunningBar.phase, "short_break");
    assert.equal(res.shortBreakRunningBar.glyph, "󰅶");
    assert.equal(res.shortBreakRunningBar.accentColor, "#9ece6a");
    assert.equal(res.shortBreakRunningBar.bold, true);
    assert.equal(res.shortBreakRunningBar.countdownTextBold, true);

    assert.equal(res.longBreakRunningBar.phase, "long_break");
    assert.equal(res.longBreakRunningBar.glyph, "󰒹");
    assert.equal(res.longBreakRunningBar.accentColor, "#ad8ee6");
    assert.equal(res.longBreakRunningBar.bold, true);
    assert.equal(res.longBreakRunningBar.countdownTextBold, true);

    // Paused across all 3 phases: pause icon, keeps phase color, unbolded countdown
    assert.equal(res.focusPausedBar.glyph, "󰏤");
    assert.equal(res.focusPausedBar.accentColor, "#7aa2f7");
    assert.equal(res.focusPausedBar.bold, false);
    assert.equal(res.focusPausedBar.countdownTextBold, false);

    assert.equal(res.shortBreakPausedBar.glyph, "󰏤");
    assert.equal(res.shortBreakPausedBar.accentColor, "#9ece6a");
    assert.equal(res.shortBreakPausedBar.bold, false);
    assert.equal(res.shortBreakPausedBar.countdownTextBold, false);

    assert.equal(res.longBreakPausedBar.glyph, "󰏤");
    assert.equal(res.longBreakPausedBar.accentColor, "#ad8ee6");
    assert.equal(res.longBreakPausedBar.bold, false);
    assert.equal(res.longBreakPausedBar.countdownTextBold, false);

    // Popup panel keeps original default colors (focus highlights accent; breaks stay neutral; primary button stays accent)
    assert.equal(res.focusRunningPanel.headerIconGlyph, "󰔛");
    assert.equal(res.focusRunningPanel.headerIconColor, "#7aa2f7");
    assert.equal(res.focusRunningPanel.statusLabelColor, "#7aa2f7");
    assert.equal(res.focusRunningPanel.heroTimeColor, "#7aa2f7");
    assert.equal(res.focusRunningPanel.progressFillColor, "#7aa2f7");
    assert.equal(res.focusRunningPanel.primaryBtnAccent, "#7aa2f7");

    for (const [panelSnap, expectedGlyph, breakColor] of [
      [res.shortBreakRunningPanel, "󰅶", "#9ece6a"],
      [res.longBreakRunningPanel, "󰒹", "#ad8ee6"]
    ]) {
      assert.equal(panelSnap.headerIconGlyph, expectedGlyph);
      assert.equal(panelSnap.headerIconColor, "#ffffff");
      assert.equal(panelSnap.heroTimeColor, "#ffffff");
      assert.notEqual(panelSnap.statusLabelColor, breakColor);
      assert.notEqual(panelSnap.statusLabelColor, "#7aa2f7");
      assert.notEqual(panelSnap.progressFillColor, breakColor);
      assert.notEqual(panelSnap.progressFillColor, "#7aa2f7");
      assert.equal(panelSnap.primaryBtnAccent, "#7aa2f7");
    }

    assert.equal(res.focusPausedPanel.headerIconGlyph, "󰏤");
    assert.equal(res.focusPausedPanel.headerIconColor, "#ffffff");
    assert.equal(res.focusPausedPanel.heroTimeColor, "#ffffff");
    assert.notEqual(res.focusPausedPanel.statusLabelColor, "#7aa2f7");
    assert.equal(res.focusPausedPanel.progressFillColor, "#7aa2f7");
    assert.equal(res.focusPausedPanel.primaryBtnAccent, "#7aa2f7");

    for (const [panelSnap, breakColor] of [
      [res.shortBreakPausedPanel, "#9ece6a"],
      [res.longBreakPausedPanel, "#ad8ee6"]
    ]) {
      assert.equal(panelSnap.headerIconGlyph, "󰏤");
      assert.equal(panelSnap.headerIconColor, "#ffffff");
      assert.equal(panelSnap.heroTimeColor, "#ffffff");
      assert.notEqual(panelSnap.statusLabelColor, breakColor);
      assert.notEqual(panelSnap.statusLabelColor, "#7aa2f7");
      assert.notEqual(panelSnap.progressFillColor, breakColor);
      assert.notEqual(panelSnap.progressFillColor, "#7aa2f7");
      assert.equal(panelSnap.primaryBtnAccent, "#7aa2f7");
    }

    // Live theme switch updates colors.toml-backed colors
    assert.deepEqual(res.swappedThemeColors, {
      accent: "#3d7bff",
      shortBreak: "#40a02b",
      longBreak: "#ea76cb"
    });
    assert.equal(res.swappedLongBreakPausedBar.accentColor, "#ea76cb");
  }
);

test(
  "primary action focus sizing, equal secondary button split, and reset button label",
  { skip: !hasQuickshellEnv },
  async () => {
    const res = await runPhaseVisualsHarness();
    assert.equal(res.error, undefined);
    assert.equal(/binding loop/i.test(res._rawOutput || ""), false);

    const states = [
      ["idle", res.focusIdleControls, "开始专注"],
      ["running", res.focusRunningControls, "暂停"],
      ["paused", res.focusPausedControls, "继续"],
    ];

    for (const [label, ctrl, expectedPrimaryText] of states) {
      assert.ok(ctrl.primary, `${label}: primary button should exist`);
      assert.ok(ctrl.skip, `${label}: skip button should exist`);
      assert.ok(ctrl.reset, `${label}: reset button should exist`);

      assert.equal(ctrl.primary.text, expectedPrimaryText);
      assert.equal(ctrl.skip.text, "结束");
      assert.equal(ctrl.reset.text, "重置");
      assert.equal(ctrl.reset.iconText, "󰑐");
      assert.equal(ctrl.reset.tooltipText, "重置当前计时 (R)");

      // Right two buttons split remaining space equally without clipping
      assert.equal(ctrl.skip.width, ctrl.reset.width);
      assert.ok(ctrl.skip.width >= ctrl.skip.implicitWidth, `${label}: skip width >= implicitWidth`);
      assert.ok(ctrl.reset.width >= ctrl.reset.implicitWidth, `${label}: reset width >= implicitWidth`);

      // Primary action clearly commands focus in width, typography, and selected state
      assert.ok(
        ctrl.primary.width > ctrl.skip.width + ctrl.reset.width,
        `${label}: primary (${ctrl.primary.width}) > skip (${ctrl.skip.width}) + reset (${ctrl.reset.width})`
      );
      assert.ok(ctrl.primary.fontSize > ctrl.skip.fontSize);
      assert.ok(ctrl.primary.iconSize > ctrl.skip.iconSize);
      assert.equal(ctrl.skip.fontSize, ctrl.reset.fontSize);
      assert.equal(ctrl.skip.iconSize, ctrl.reset.iconSize);
      assert.equal(ctrl.primary.selected, true);
      assert.equal(ctrl.skip.selected, false);
      assert.equal(ctrl.reset.selected, false);

      // Flush row width and height alignment
      assert.equal(
        ctrl.primary.width + ctrl.skip.width + ctrl.reset.width + ctrl.controlsRowSpacing * 2,
        ctrl.controlsRowWidth
      );
      assert.equal(ctrl.skip.height, ctrl.primary.height);
      assert.equal(ctrl.reset.height, ctrl.primary.height);
    }

    // Widths stay stable across idle / running / paused label changes
    assert.equal(res.focusIdleControls.primary.width, res.focusRunningControls.primary.width);
    assert.equal(res.focusRunningControls.primary.width, res.focusPausedControls.primary.width);
    assert.equal(res.focusIdleControls.skip.width, res.focusRunningControls.skip.width);
    assert.equal(res.focusRunningControls.skip.width, res.focusPausedControls.skip.width);

    // Clicking reset button resets timer to idle
    assert.equal(res.afterResetClickStatus, "idle");
  }
);
